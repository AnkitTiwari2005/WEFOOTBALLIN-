import { NextResponse } from "next/server";
import { z } from "zod";
import { isRazorpayConfigured } from "@/lib/env";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { issueRazorpayRefund } from "@/lib/server/razorpay";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseServer } from "@/lib/supabase/server";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

const RainCancelSchema = z.object({
  reason: z.enum(["CANCELLED_RAIN", "CANCELLED_OPS"]).default("CANCELLED_RAIN"),
  message: z.string().trim().min(5).max(240),
  flipSiteBanner: z.boolean().optional().default(true),
});

export const POST = withApiHandler("admin.games.cancel", async (req, { requestId, params }) => {
  const gameId = params?.id?.trim();
  if (!gameId) throw new AppError("ERR_VALIDATION", "Game ID required.", 400);

  const ssr = getSupabaseServer();
  const authRes = ssr ? await ssr.auth.getUser() : { data: { user: null } };
  const user = authRes.data.user;
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Ops admin login required.", 401);

  const db = getSupabaseAdmin();
  const { data: profile } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "ops_admin") {
    throw new AppError("ERR_FORBIDDEN", "Ops admin role required.", 403);
  }

  const raw = await req.json().catch(() => null);
  const input = RainCancelSchema.parse(raw);

  const { data: game } = await db.from("games").select("id, title").eq("id", gameId).maybeSingle();
  if (!game) throw new AppError("ERR_NOT_FOUND", "Match not found.", 404);

  await db
    .from("games")
    .update({ status: input.reason, weather_note: input.message, updated_at: new Date().toISOString() })
    .eq("id", gameId);

  if (input.flipSiteBanner && input.reason === "CANCELLED_RAIN") {
    await db
      .from("platform_settings")
      .upsert({
        key: "pitch_weather_status",
        value: { state: "rain_watch", label: "Rain Watch Active", alertBanner: input.message },
        updated_at: new Date().toISOString(),
      });
  }

  const { data: activeBookings } = await db
    .from("bookings")
    .select("id, ticket_code, contact_phone_e164, user_id, pay_method, total_inr, wallet_used_inr, razorpay_payment_id, status")
    .eq("game_id", gameId)
    .in("status", ["CONFIRMED", "RESERVED_TURF"]);

  let refundedCount = 0;
  for (const b of activeBookings ?? []) {
    await db
      .from("bookings")
      .update({
        status: b.total_inr > 0 && b.pay_method !== "turf" ? "REFUND_PENDING" : "CANCELLED",
        cancelled_at: new Date().toISOString(),
        cancel_reason: input.message,
      })
      .eq("id", b.id);

    if (b.wallet_used_inr > 0 && b.user_id) {
      await db.from("wallet_transactions").insert({
        user_id: b.user_id,
        amount_inr: b.wallet_used_inr,
        reason: "CANCEL_CREDIT",
        reference_type: "booking",
        reference_id: b.id,
        note: `Rainout wallet restore (${b.ticket_code})`,
      });
    }

    if (b.total_inr > 0 && b.razorpay_payment_id && isRazorpayConfigured()) {
      const { data: refundRow } = await db
        .from("refunds")
        .insert({
          booking_id: b.id,
          razorpay_payment_id: b.razorpay_payment_id,
          amount_inr: b.total_inr,
          reason: "RAIN_CANCEL",
          status: "QUEUED",
        })
        .select("id")
        .single();

      if (refundRow) {
        try {
          const rzp = await issueRazorpayRefund({
            paymentId: b.razorpay_payment_id,
            amountInr: b.total_inr,
            reason: "RAIN_CANCEL",
            bookingId: b.id,
          });
          await db
            .from("refunds")
            .update({ status: "PROCESSED", razorpay_refund_id: rzp.id, processed_at: new Date().toISOString() })
            .eq("id", refundRow.id);
          refundedCount++;
        } catch (err) {
          await db
            .from("refunds")
            .update({ status: "FAILED", attempts: 1, last_error: err instanceof Error ? err.message : "Refund fail" })
            .eq("id", refundRow.id);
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

  await db.from("audit_logs").insert({
    actor_id: user.id,
    actor_role: "ops_admin",
    action: input.reason,
    target_type: "game",
    target_id: gameId,
    metadata: { affectedBookings: (activeBookings ?? []).length, refundedCount },
  });

  return NextResponse.json({
    ok: true,
    requestId,
    affectedBookings: (activeBookings ?? []).length,
    refundedCount,
  });
});
