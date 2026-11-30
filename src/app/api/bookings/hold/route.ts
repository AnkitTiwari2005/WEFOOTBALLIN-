import { NextResponse } from "next/server";
import { dbQueryOne, getDbPool } from "@/lib/db";
import { getEnv, isRazorpayConfigured } from "@/lib/env";
import { getSessionUser } from "@/lib/server/auth";
import { generateTicketCode, signQrPayload } from "@/lib/server/crypto";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { createRazorpayMatchOrder } from "@/lib/server/razorpay";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { BookingHoldInputSchema } from "@/lib/validators/common";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("bookings.hold", async (req, { requestId }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("booking_hold", ip);

  const raw = await req.json().catch(() => null);
  const input = BookingHoldInputSchema.parse(raw);

  await verifyTurnstileToken(input.turnstileToken, ip);
  await enforceRateLimit("booking_hold", `${ip}:${input.contactPhone}`);

  const user = await getSessionUser();
  const userId = user?.id ?? null;

  if (input.payMethod === "turf" && !userId) {
    throw new AppError("ERR_UNAUTHORIZED", "Verify your WhatsApp number via OTP to book Pay at Turf.", 401);
  }
  if (input.useWallet && !userId) {
    throw new AppError("ERR_UNAUTHORIZED", "Sign in to apply wallet credits.", 401);
  }

  const ticketCode = generateTicketCode();
  const qrHmac = signQrPayload(ticketCode, input.gameId);

  let holdRow: {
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

  try {
    const res = await dbQueryOne<{ data: typeof holdRow }>(
      `select public.rpc_create_booking_hold(
        $1::uuid, $2::uuid, $3::uuid, $4::text, $5::text,
        $6::pitch_pos, $7::int, $8::pay_method_type, $9::text, $10::text,
        $11::text, $12::boolean, $13::jsonb, $14::int
      ) as data`,
      [
        input.idempotencyKey,
        input.gameId,
        userId,
        input.contactName,
        input.contactPhone,
        input.primaryPos,
        input.spots,
        input.payMethod,
        ticketCode,
        qrHmac,
        input.promoCode ?? null,
        input.useWallet,
        JSON.stringify(input.slots ?? []),
        10,
      ]
    );
    if (!res) throw new Error("Empty RPC response");
    holdRow = res.data;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw mapPostgresError(err as { message?: string; code?: string });
  }

  let razorpayOrderId = holdRow.razorpayOrderId ?? null;

  if (holdRow.status === "HOLD" && holdRow.totalInr > 0 && !razorpayOrderId) {
    if (!isRazorpayConfigured()) {
      await getDbPool().query(
        `update public.bookings set status = 'EXPIRED', hold_expires_at = now() where id = $1`,
        [holdRow.bookingId]
      );
      await getDbPool().query(`select public.fn_reap_and_count_occupied($1)`, [input.gameId]);
      throw new AppError("ERR_SERVICE_UNCONFIGURED", "Online payment gateway is unavailable right now.", 503);
    }

    try {
      const order = await createRazorpayMatchOrder({
        amountInr: holdRow.totalInr,
        ticketCode: holdRow.ticketCode,
        bookingId: holdRow.bookingId,
        gameId: input.gameId,
      });
      razorpayOrderId = order.id;
      await getDbPool().query(`update public.bookings set razorpay_order_id = $1 where id = $2`, [
        order.id,
        holdRow.bookingId,
      ]);
    } catch (rzpErr) {
      await getDbPool().query(
        `update public.bookings set status = 'EXPIRED', hold_expires_at = now() - interval '1 second' where id = $1`,
        [holdRow.bookingId]
      );
      await getDbPool().query(`select public.fn_reap_and_count_occupied($1)`, [input.gameId]);
      throw new AppError(
        "ERR_UPSTREAM_ERROR",
        "Could not initialize Razorpay checkout. No spot was charged — please retry.",
        502,
        { retryable: true, meta: { reason: rzpErr instanceof Error ? rzpErr.message : "Razorpay order error" } }
      );
    }
  }

  if (holdRow.status === "CONFIRMED" || holdRow.status === "RESERVED_TURF") {
    const appUrl = getEnv().NEXT_PUBLIC_APP_URL;
    await enqueueWhatsAppNotification({
      toE164: input.contactPhone,
      eventType: holdRow.status === "RESERVED_TURF" ? "BOOKING_TURF_RESERVED" : "BOOKING_CONFIRMED",
      dedupeKey: `pass:${holdRow.bookingId}:${holdRow.status}`,
      text: `WEFOOTBALLIN' Match Pass ${holdRow.ticketCode} locked (${input.spots} spot${input.spots > 1 ? "s" : ""}). ${
        holdRow.status === "RESERVED_TURF" ? `Pay ₹${holdRow.totalInr} to host at turf.` : `Paid ₹${holdRow.totalInr}.`
      } View pass: ${appUrl}/passes/${holdRow.ticketCode}`,
    });
  }

  return NextResponse.json({
    ok: true,
    requestId,
    booking: {
      ...holdRow,
      qrPayload: `${getEnv().NEXT_PUBLIC_APP_URL}/verify?code=${encodeURIComponent(holdRow.ticketCode)}&g=${encodeURIComponent(input.gameId)}&s=${encodeURIComponent(qrHmac)}`,
      razorpayOrderId,
      razorpayKeyId: getEnv().NEXT_PUBLIC_RAZORPAY_KEY_ID || undefined,
    },
  });
});
