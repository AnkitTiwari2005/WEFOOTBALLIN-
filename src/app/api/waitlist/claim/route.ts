import { NextResponse } from "next/server";
import { z } from "zod";
import { getEnv, isRazorpayConfigured } from "@/lib/env";
import { generateTicketCode, signQrPayload } from "@/lib/server/crypto";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { createRazorpayMatchOrder } from "@/lib/server/razorpay";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const ClaimSchema = z.object({
  offerToken: z.string().min(10),
  idempotencyKey: z.string().uuid(),
});

export const POST = withApiHandler("waitlist.claim", async (req, { requestId }) => {
  await enforceRateLimit("booking_hold", getClientIp(req));
  const raw = await req.json().catch(() => null);
  const input = ClaimSchema.parse(raw);

  const db = getSupabaseAdmin();
  const { data: waiter } = await db
    .from("waitlist_entries")
    .select("game_id")
    .eq("offer_token", input.offerToken)
    .maybeSingle();

  if (!waiter) {
    throw new AppError("ERR_NOT_FOUND", "Waitlist claim link is invalid or expired.", 404);
  }

  const ticketCode = generateTicketCode();
  const qrHmac = signQrPayload(ticketCode, waiter.game_id);

  const { data: holdData, error } = await db.rpc("rpc_claim_waitlist_offer", {
    p_offer_token: input.offerToken,
    p_idempotency_key: input.idempotencyKey,
    p_ticket_code: ticketCode,
    p_qr_hmac: qrHmac,
    p_hold_ttl_mins: 10,
  });

  if (error) {
    throw mapPostgresError(error);
  }

  const hold = holdData as {
    bookingId: string;
    ticketCode: string;
    totalInr: number;
    razorpayOrderId?: string | null;
  };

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
    await db.from("bookings").update({ razorpay_order_id: order.id }).eq("id", hold.bookingId);
  }

  return NextResponse.json({
    ok: true,
    requestId,
    booking: { ...hold, razorpayOrderId, razorpayKeyId: getEnv().NEXT_PUBLIC_RAZORPAY_KEY_ID || undefined },
  });
});
