import { NextResponse } from "next/server";
import { z } from "zod";
import { dbQueryOne, getDbPool } from "@/lib/db";
import { getEnv, isRazorpayConfigured } from "@/lib/env";
import { generateTicketCode, signQrPayload } from "@/lib/server/crypto";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { createRazorpayMatchOrder } from "@/lib/server/razorpay";

const ClaimSchema = z.object({
  offerToken: z.string().min(10),
  idempotencyKey: z.string().uuid(),
});

export const POST = withApiHandler("waitlist.claim", async (req, { requestId }) => {
  await enforceRateLimit("booking_hold", getClientIp(req));
  const raw = await req.json().catch(() => null);
  const input = ClaimSchema.parse(raw);

  const waiter = await dbQueryOne<{ game_id: string }>(
    `select game_id from public.waitlist_entries where offer_token = $1`,
    [input.offerToken]
  );
  if (!waiter) throw new AppError("ERR_NOT_FOUND", "Waitlist claim link is invalid or expired.", 404);

  const ticketCode = generateTicketCode();
  const qrHmac = signQrPayload(ticketCode, waiter.game_id);

  let hold: { bookingId: string; ticketCode: string; totalInr: number; razorpayOrderId?: string | null };
  try {
    const row = await dbQueryOne<{ data: typeof hold }>(
      `select public.rpc_claim_waitlist_offer($1, $2::uuid, $3, $4, 10) as data`,
      [input.offerToken, input.idempotencyKey, ticketCode, qrHmac]
    );
    if (!row) throw new Error("Empty waitlist claim RPC");
    hold = row.data;
  } catch (err) {
    throw mapPostgresError(err as { message?: string; code?: string });
  }

  let razorpayOrderId = hold.razorpayOrderId ?? null;
  if (hold.totalInr > 0 && !razorpayOrderId) {
    if (!isRazorpayConfigured()) {
      throw new AppError("ERR_SERVICE_UNCONFIGURED", "Payment gateway unavailable.", 503);
    }
    const order = await createRazorpayMatchOrder({
      amountInr: hold.totalInr,
      ticketCode: hold.ticketCode,
      bookingId: hold.bookingId,
      gameId: waiter.game_id,
    });
    razorpayOrderId = order.id;
    await getDbPool().query(`update public.bookings set razorpay_order_id = $1 where id = $2`, [
      order.id,
      hold.bookingId,
    ]);
  }

  const claimedQrHmac = signQrPayload(hold.ticketCode, waiter.game_id);
  return NextResponse.json({
    ok: true,
    requestId,
    booking: {
      ...hold,
      qrPayload: `${getEnv().NEXT_PUBLIC_APP_URL}/verify?code=${encodeURIComponent(hold.ticketCode)}&g=${encodeURIComponent(waiter.game_id)}&s=${encodeURIComponent(claimedQrHmac)}`,
      razorpayOrderId,
      razorpayKeyId: getEnv().NEXT_PUBLIC_RAZORPAY_KEY_ID || undefined,
    },
  });
});
