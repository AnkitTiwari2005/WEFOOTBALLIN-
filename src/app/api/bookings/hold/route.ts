import { NextResponse } from "next/server";
import { getEnv, isRazorpayConfigured } from "@/lib/env";
import { generateTicketCode, signQrPayload } from "@/lib/server/crypto";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { createRazorpayMatchOrder } from "@/lib/server/razorpay";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseServer } from "@/lib/supabase/server";
import { BookingHoldInputSchema } from "@/lib/validators/common";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("bookings.hold", async (req, { requestId }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("booking_hold", ip);

  const raw = await req.json().catch(() => null);
  const input = BookingHoldInputSchema.parse(raw);

  await verifyTurnstileToken(input.turnstileToken, ip);
  await enforceRateLimit("booking_hold", `${ip}:${input.contactPhone}`);

  const ssr = getSupabaseServer();
  const authRes = ssr ? await ssr.auth.getUser() : { data: { user: null } };
  const userId = authRes.data.user?.id ?? null;

  if (input.payMethod === "turf" && !userId) {
    throw new AppError(
      "ERR_UNAUTHORIZED",
      "Sign in with WhatsApp OTP or Google to reserve a Pay-at-Turf spot.",
      401
    );
  }
  if (input.useWallet && !userId) {
    throw new AppError("ERR_UNAUTHORIZED", "Sign in to apply wallet credits.", 401);
  }

  const db = getSupabaseAdmin();
  const ticketCode = generateTicketCode();
  const qrHmac = signQrPayload(ticketCode, input.gameId);

  const { data: holdData, error: rpcError } = await db.rpc("rpc_create_booking_hold", {
    p_idempotency_key: input.idempotencyKey,
    p_game_id: input.gameId,
    p_user_id: userId,
    p_contact_name: input.contactName,
    p_contact_phone_e164: input.contactPhone,
    p_primary_pos: input.primaryPos,
    p_spots: input.spots,
    p_pay_method: input.payMethod,
    p_ticket_code: ticketCode,
    p_qr_hmac: qrHmac,
    p_promo_code: input.promoCode ?? null,
    p_use_wallet: input.useWallet,
    p_slots_json: input.slots ?? [],
    p_hold_ttl_mins: 10,
  });

  if (rpcError) {
    throw mapPostgresError(rpcError);
  }

  const hold = holdData as {
    idempotent: boolean;
    bookingId: string;
    ticketCode: string;
    status: string;
    totalInr: number;
    subtotalInr: number;
    discountInr: number;
    walletUsedInr: number;
    razorpayOrderId?: string | null;
    holdExpiresAt?: string | null;
  };

  let razorpayOrderId = hold.razorpayOrderId ?? null;

  if (hold.status === "HOLD" && hold.totalInr > 0 && !razorpayOrderId) {
    if (!isRazorpayConfigured()) {
      // Compensating rollback so unconfigured Razorpay never holds pitch inventory!
      await db.from("bookings").update({ status: "EXPIRED", hold_expires_at: new Date().toISOString() }).eq("id", hold.bookingId);
      await db.rpc("fn_reap_and_count_occupied", { p_game_id: input.gameId });
      throw new AppError("ERR_SERVICE_UNCONFIGURED", "Online payment gateway is unavailable right now.", 503);
    }

    try {
      const order = await createRazorpayMatchOrder({
        amountInr: hold.totalInr,
        ticketCode: hold.ticketCode,
        bookingId: hold.bookingId,
        gameId: input.gameId,
      });
      razorpayOrderId = order.id;

      await db
        .from("bookings")
        .update({ razorpay_order_id: order.id })
        .eq("id", hold.bookingId);
    } catch (rzpErr) {
      // Compensating rollback: release held spots + wallet/promo immediately if Razorpay API fails!
      await db
        .from("bookings")
        .update({ status: "EXPIRED", hold_expires_at: new Date(Date.now() - 1000).toISOString() })
        .eq("id", hold.bookingId);
      await db.rpc("fn_reap_and_count_occupied", { p_game_id: input.gameId });
      throw new AppError(
        "ERR_UPSTREAM_ERROR",
        "Could not start Razorpay checkout. No spot was charged — please retry.",
        502,
        { retryable: true, meta: { reason: rzpErr instanceof Error ? rzpErr.message : "Razorpay order error" } }
      );
    }
  }

  if (hold.status === "CONFIRMED" || hold.status === "RESERVED_TURF") {
    const appUrl = getEnv().NEXT_PUBLIC_APP_URL;
    await enqueueWhatsAppNotification({
      toE164: input.contactPhone,
      eventType: hold.status === "RESERVED_TURF" ? "BOOKING_TURF_RESERVED" : "BOOKING_CONFIRMED",
      dedupeKey: `pass:${hold.bookingId}:${hold.status}`,
      text: `WEFOOTBALLIN' Match Pass ${hold.ticketCode} locked (${input.spots} spot${input.spots > 1 ? "s" : ""}). ${
        hold.status === "RESERVED_TURF" ? `Pay ₹${hold.totalInr} to host at turf.` : `Paid ₹${hold.totalInr}.`
      } View pass: ${appUrl}/passes/${hold.ticketCode}`,
    });
  }

  return NextResponse.json({
    ok: true,
    requestId,
    booking: {
      ...hold,
      razorpayOrderId,
      razorpayKeyId: getEnv().NEXT_PUBLIC_RAZORPAY_KEY_ID || undefined,
    },
  });
});
