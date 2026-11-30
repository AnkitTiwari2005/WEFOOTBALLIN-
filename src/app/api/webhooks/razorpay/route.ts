import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { verifyRazorpayWebhookSignature } from "@/lib/server/crypto";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { issueRazorpayRefund } from "@/lib/server/razorpay";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

interface RazorpayWebhookPayload {
  event: string;
  payload?: {
    payment?: { entity?: { id: string; order_id?: string } };
    order?: { entity?: { id: string } };
    refund?: { entity?: { id: string; payment_id?: string } };
  };
}

export const POST = withApiHandler("webhooks.razorpay", async (req, { requestId }) => {
  const env = getEnv();
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    throw new AppError("ERR_SERVICE_UNCONFIGURED", "Razorpay webhook secret not configured.", 503);
  }

  const signature = req.headers.get("x-razorpay-signature");
  if (!signature) {
    throw new AppError("ERR_PAYMENT_SIGNATURE", "Missing webhook signature.", 401);
  }

  const rawBody = await req.text();
  const isValid = verifyRazorpayWebhookSignature({
    rawBody,
    signature,
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
  });

  if (!isValid) {
    throw new AppError("ERR_PAYMENT_SIGNATURE", "Webhook HMAC verification failed.", 401);
  }

  const eventId = req.headers.get("x-razorpay-event-id") ?? `wh_${Date.now()}`;
  const body = JSON.parse(rawBody) as RazorpayWebhookPayload;
  const db = getSupabaseAdmin();

  const { data: existing } = await db.from("payment_events").select("id").eq("id", eventId).maybeSingle();
  if (existing) {
    return NextResponse.json({ ok: true, requestId, deduplicated: true });
  }

  const paymentEntity = body.payload?.payment?.entity;
  const orderId = paymentEntity?.order_id ?? body.payload?.order?.entity?.id;
  const paymentId = paymentEntity?.id;

  await db.from("payment_events").insert({
    id: eventId,
    event_type: body.event,
    razorpay_order_id: orderId ?? null,
    razorpay_payment_id: paymentId ?? null,
    payload: body,
  });

  if ((body.event === "payment.captured" || body.event === "order.paid") && orderId && paymentId) {
    const { data, error } = await db.rpc("rpc_confirm_paid_booking", {
      p_razorpay_order_id: orderId,
      p_razorpay_payment_id: paymentId,
      p_slots_json: [],
    });

    if (error) {
      throw new AppError("ERR_INTERNAL", `Webhook confirm failed: ${error.message}`, 500, { retryable: true });
    }

    const res = data as {
      outcome: string;
      bookingId: string;
      ticketCode?: string;
      phone?: string;
      refundId?: string;
      amountInr?: number;
    };

    if (res.outcome === "CONFIRMED" && res.phone && res.ticketCode) {
      await enqueueWhatsAppNotification({
        toE164: res.phone,
        eventType: "BOOKING_CONFIRMED",
        dedupeKey: `confirmed:${res.bookingId}`,
        text: `You're on the teamsheet! WEFOOTBALLIN' Pass: ${res.ticketCode}. Ticket: ${env.NEXT_PUBLIC_APP_URL}/passes/${res.ticketCode}`,
      });
    } else if (res.outcome === "OVERBOOKED_REFUNDED" && res.refundId) {
      try {
        const rzpRefund = await issueRazorpayRefund({
          paymentId,
          amountInr: res.amountInr ?? 0,
          reason: "OVERBOOK_COMPENSATION",
          bookingId: res.bookingId,
        });
        await db
          .from("refunds")
          .update({ status: "PROCESSED", razorpay_refund_id: rzpRefund.id, processed_at: new Date().toISOString() })
          .eq("id", res.refundId);
      } catch (refundErr) {
        await db
          .from("refunds")
          .update({ status: "FAILED", attempts: 1, last_error: refundErr instanceof Error ? refundErr.message : "Refund fail" })
          .eq("id", res.refundId);
      }
    }
  }

  if (body.event === "payment.failed" && orderId) {
    const { data: failedBooking } = await db
      .from("bookings")
      .update({ status: "EXPIRED", hold_expires_at: new Date().toISOString() })
      .eq("razorpay_order_id", orderId)
      .eq("status", "HOLD")
      .select("game_id")
      .maybeSingle();

    if (failedBooking?.game_id) {
      await db.rpc("fn_reap_and_count_occupied", { p_game_id: failedBooking.game_id });
    }
  }

  if (body.event === "refund.processed" && body.payload?.refund?.entity?.id) {
    await db
      .from("refunds")
      .update({ status: "PROCESSED", processed_at: new Date().toISOString() })
      .eq("razorpay_refund_id", body.payload.refund.entity.id);
  }

  return NextResponse.json({ ok: true, requestId, processed: body.event });
});
