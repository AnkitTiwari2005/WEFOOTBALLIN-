import { NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery, dbQueryOne, getDbPool } from "@/lib/db";
import { isRazorpayConfigured } from "@/lib/env";
import { getSessionUser } from "@/lib/server/auth";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { issueRazorpayRefund } from "@/lib/server/razorpay";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

const RainCancelSchema = z.object({
  reason: z.enum(["CANCELLED_RAIN", "CANCELLED_OPS"]).default("CANCELLED_RAIN"),
  message: z.string().trim().min(5).max(240),
  flipSiteBanner: z.boolean().optional().default(true),
});

export const POST = withApiHandler("admin.games.cancel", async (req, { requestId, params }) => {
  const gameId = params?.id?.trim();
  if (!gameId) throw new AppError("ERR_VALIDATION", "Game ID required.", 400);

  const user = await getSessionUser();
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Ops admin login required.", 401);
  if (user.role !== "ops_admin") throw new AppError("ERR_FORBIDDEN", "Ops admin role required.", 403);

  const raw = await req.json().catch(() => null);
  const input = RainCancelSchema.parse(raw);

  const pool = getDbPool();
  const game = await dbQueryOne<{ id: string; title: string }>(
    `select id, title from public.games where id = $1`,
    [gameId]
  );
  if (!game) throw new AppError("ERR_NOT_FOUND", "Match not found.", 404);

  await pool.query(
    `update public.games set status = $2::game_status, weather_note = $3, updated_at = now() where id = $1`,
    [gameId, input.reason, input.message]
  );

  if (input.flipSiteBanner && input.reason === "CANCELLED_RAIN") {
    await pool.query(
      `insert into public.platform_settings (key, value, updated_at)
       values ('pitch_weather_status', $1::jsonb, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [JSON.stringify({ state: "rain_watch", label: "Rain Watch Active", alertBanner: input.message })]
    );
  }

  const activeBookings = await dbQuery<{
    id: string;
    ticket_code: string;
    contact_phone_e164: string;
    user_id: string | null;
    pay_method: string;
    total_inr: number;
    wallet_used_inr: number;
    razorpay_payment_id: string | null;
  }>(
    `select id, ticket_code, contact_phone_e164, user_id, pay_method, total_inr, wallet_used_inr, razorpay_payment_id
       from public.bookings
      where game_id = $1 and status in ('CONFIRMED', 'RESERVED_TURF')`,
    [gameId]
  );

  let refundedCount = 0;
  for (const b of activeBookings) {
    await pool.query(
      `update public.bookings
          set status = $2::booking_status, cancelled_at = now(), cancel_reason = $3
        where id = $1`,
      [b.id, b.total_inr > 0 && b.pay_method !== "turf" ? "REFUND_PENDING" : "CANCELLED", input.message]
    );

    if (b.wallet_used_inr > 0 && b.user_id) {
      await pool.query(
        `insert into public.wallet_transactions (user_id, amount_inr, reason, reference_type, reference_id, note)
         values ($1, $2, 'CANCEL_CREDIT', 'booking', $3, $4)`,
        [b.user_id, b.wallet_used_inr, b.id, `Rainout wallet restore (${b.ticket_code})`]
      );
    }

    if (b.total_inr > 0 && b.razorpay_payment_id && isRazorpayConfigured()) {
      const refRow = await dbQueryOne<{ id: string }>(
        `insert into public.refunds (booking_id, razorpay_payment_id, amount_inr, reason, status)
         values ($1, $2, $3, 'RAIN_CANCEL', 'QUEUED')
         returning id`,
        [b.id, b.razorpay_payment_id, b.total_inr]
      );
      if (refRow) {
        try {
          const rzp = await issueRazorpayRefund({
            paymentId: b.razorpay_payment_id,
            amountInr: b.total_inr,
            reason: "RAIN_CANCEL",
            bookingId: b.id,
          });
          await pool.query(
            `update public.refunds set status = 'PROCESSED', razorpay_refund_id = $2, processed_at = now() where id = $1`,
            [refRow.id, rzp.id]
          );
          refundedCount++;
        } catch (err) {
          await pool.query(
            `update public.refunds set status = 'FAILED', attempts = 1, last_error = $2 where id = $1`,
            [refRow.id, err instanceof Error ? err.message : "Refund fail"]
          );
        }
      }
    }

    await enqueueWhatsAppNotification({
      toE164: b.contact_phone_e164,
      eventType: "GAME_RAIN_CANCELLED",
      dedupeKey: `rain_cancel:${b.id}`,
      text: `WEFOOTBALLIN' Match Update: ${game.title} (${b.ticket_code}) has been called off (${input.message}). ${
        b.total_inr > 0 && b.pay_method !== "turf"
          ? `100% refund of ₹${b.total_inr} has been initiated automatically.`
          : "No payment was collected."
      }`,
    });
  }

  await pool.query(
    `insert into public.audit_logs (actor_id, actor_role, action, target_type, target_id, metadata)
     values ($1, 'ops_admin', $2, 'game', $3, $4::jsonb)`,
    [user.id, input.reason, gameId, JSON.stringify({ affectedBookings: activeBookings.length, refundedCount })]
  );

  return NextResponse.json({
    ok: true,
    requestId,
    affectedBookings: activeBookings.length,
    refundedCount,
  });
});
