import { NextResponse } from "next/server";
import { dbQueryOne, getDbPool } from "@/lib/db";
import { getEnv, isRazorpayConfigured } from "@/lib/env";
import { verifyRazorpayPaymentSignature } from "@/lib/server/crypto";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { issueRazorpayRefund } from "@/lib/server/razorpay";
import { BookingVerifyInputSchema } from "@/lib/validators/common";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("bookings.verify", async (req, { requestId }) => {
  await enforceRateLimit("booking_hold", getClientIp(req));
  if (!isRazorpayConfigured()) {
    throw new AppError("ERR_SERVICE_UNCONFIGURED", "Razorpay is not configured.", 503);
  }

  const raw = await req.json().catch(() => null);
  const input = BookingVerifyInputSchema.parse(raw);
  const env = getEnv();

  const valid = verifyRazorpayPaymentSignature({
    orderId: input.razorpayOrderId,
    paymentId: input.razorpayPaymentId,
    signature: input.razorpaySignature,
    secret: env.RAZORPAY_KEY_SECRET,
  });
  if (!valid) {
    throw new AppError("ERR_PAYMENT_SIGNATURE", "Invalid payment verification signature.", 400);
  }

  const pool = getDbPool();
  await pool.query(
    `insert into public.payment_events (id, event_type, razorpay_order_id, razorpay_payment_id, payload)
     values ($1, 'client.verify', $2, $3, $4::jsonb)
     on conflict (id) do nothing`,
    [`verify:${input.razorpayPaymentId}`, input.razorpayOrderId, input.razorpayPaymentId, JSON.stringify(input)]
  );

  let result: {
    outcome: "CONFIRMED" | "ALREADY_CONFIRMED" | "OVERBOOKED_REFUNDED" | "ALREADY_HANDLED";
    bookingId: string;
    ticketCode?: string;
    phone?: string;
    refundId?: string;
    amountInr?: number;
    razorpayPaymentId?: string;
  };

  try {
    const row = await dbQueryOne<{ data: typeof result }>(
      `select public.rpc_confirm_paid_booking($1, $2, '[]'::jsonb) as data`,
      [input.razorpayOrderId, input.razorpayPaymentId]
    );
    if (!row) throw new Error("Empty verify RPC result");
    result = row.data;
  } catch (err) {
    throw mapPostgresError(err as { message?: string; code?: string });
  }

  if (result.outcome === "CONFIRMED" && result.phone && result.ticketCode) {
    await enqueueWhatsAppNotification({
      toE164: result.phone,
      eventType: "BOOKING_CONFIRMED",
      dedupeKey: `confirmed:${result.bookingId}`,
      text: `You're on the teamsheet! WEFOOTBALLIN' Pass: ${result.ticketCode}. Ticket: ${env.NEXT_PUBLIC_APP_URL}/passes/${result.ticketCode}`,
    });
  }

  if (result.outcome === "OVERBOOKED_REFUNDED" && result.razorpayPaymentId && result.refundId) {
    try {
      const rzpRefund = await issueRazorpayRefund({
        paymentId: result.razorpayPaymentId,
        amountInr: result.amountInr ?? 0,
        reason: "OVERBOOK_COMPENSATION",
        bookingId: result.bookingId,
      });
      await pool.query(
        `update public.refunds set status = 'PROCESSED', razorpay_refund_id = $2, processed_at = now() where id = $1`,
        [result.refundId, rzpRefund.id]
      );
    } catch (refundErr) {
      await pool.query(
        `update public.refunds set status = 'FAILED', attempts = 1, last_error = $2 where id = $1`,
        [result.refundId, refundErr instanceof Error ? refundErr.message : "Refund error"]
      );
    }

    if (result.phone) {
      await enqueueWhatsAppNotification({
        toE164: result.phone,
        eventType: "OVERBOOK_REFUND",
        dedupeKey: `overbook:${result.bookingId}`,
        text: `Heads up from WEFOOTBALLIN': the last spot filled before your UPI confirmation completed. A full refund of ₹${result.amountInr} (+ ₹50 wallet credit) has been initiated automatically.`,
      });
    }

    throw new AppError(
      "ERR_INSUFFICIENT_SPOTS",
      "The final spot filled before your UPI confirmation completed. A full refund has been initiated automatically.",
      409
    );
  }

  return NextResponse.json({
    ok: true,
    requestId,
    outcome: result.outcome,
    bookingId: result.bookingId,
    ticketCode: result.ticketCode,
  });
});
