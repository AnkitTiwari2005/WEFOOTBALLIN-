import { NextResponse } from "next/server";
import { getEnv, isRazorpayConfigured } from "@/lib/env";
import { verifyRazorpayPaymentSignature } from "@/lib/server/crypto";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { issueRazorpayRefund } from "@/lib/server/razorpay";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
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

  const db = getSupabaseAdmin();

  await db
    .from("payment_events")
    .upsert(
      {
        id: `verify:${input.razorpayPaymentId}`,
        event_type: "client.verify",
        razorpay_order_id: input.razorpayOrderId,
        razorpay_payment_id: input.razorpayPaymentId,
        payload: input,
      },
      { onConflict: "id", ignoreDuplicates: true }
    );

  const { data, error } = await db.rpc("rpc_confirm_paid_booking", {
    p_razorpay_order_id: input.razorpayOrderId,
    p_razorpay_payment_id: input.razorpayPaymentId,
    p_slots_json: [],
  });

  if (error) {
    throw mapPostgresError(error);
  }

  const result = data as {
    outcome: "CONFIRMED" | "ALREADY_CONFIRMED" | "OVERBOOKED_REFUNDED" | "ALREADY_HANDLED";
    bookingId: string;
    ticketCode?: string;
    phone?: string;
    refundId?: string;
    amountInr?: number;
    razorpayPaymentId?: string;
  };

  if (result.outcome === "CONFIRMED" && result.phone && result.ticketCode) {
    await enqueueWhatsAppNotification({
      toE164: result.phone,
      eventType: "BOOKING_CONFIRMED",
      dedupeKey: `confirmed:${result.bookingId}`,
      text: `You're on the teamsheet! WEFOOTBALLIN' Pass: ${result.ticketCode}. Arrive 10 mins pre-kickoff for bibs. Ticket: ${env.NEXT_PUBLIC_APP_URL}/passes/${result.ticketCode}`,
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
      await db
        .from("refunds")
        .update({ status: "PROCESSED", razorpay_refund_id: rzpRefund.id, processed_at: new Date().toISOString() })
        .eq("id", result.refundId);
    } catch (refundErr) {
      await db
        .from("refunds")
        .update({ status: "FAILED", attempts: 1, last_error: refundErr instanceof Error ? refundErr.message : "Refund error" })
        .eq("id", result.refundId);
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
