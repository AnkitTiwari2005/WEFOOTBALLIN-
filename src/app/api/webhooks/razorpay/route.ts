import { NextResponse } from "next/server";
import { dbQueryOne, getDbPool } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { verifyRazorpayWebhookSignature } from "@/lib/server/crypto";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { issueRazorpayRefund } from "@/lib/server/razorpay";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

interface RazorpayWebhookPayload {
  event: string;
  payload?: {
    payment?: { entity?: { id: string; order_id?: string } };
    order?: { entity?: { id: string } };
    refund?: { entity?: { id: string } };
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
  if (!verifyRazorpayWebhookSignature({ rawBody, signature, webhookSecret: env.RAZORPAY_WEBHOOK_SECRET })) {
    throw new AppError("ERR_PAYMENT_SIGNATURE", "Webhook HMAC verification failed.", 401);
  }

  const eventId = req.headers.get("x-razorpay-event-id") ?? `wh_${Date.now()}`;
  const existing = await dbQueryOne<{ id: string }>(`select id from public.payment_events where id = $1`, [eventId]);
  if (existing) {
    return NextResponse.json({ ok: true, requestId, deduplicated: true });
  }

  const body = JSON.parse(rawBody) as RazorpayWebhookPayload;
  const paymentEntity = body.payload?.payment?.entity;
  const orderId = paymentEntity?.order_id ?? body.payload?.order?.entity?.id;
  const paymentId = paymentEntity?.id;
  const pool = getDbPool();

  await pool.query(
    `insert into public.payment_events (id, event_type, razorpay_order_id, razorpay_payment_id, payload)
     values ($1, $2, $3, $4, $5::jsonb)`,
    [eventId, body.event, orderId ?? null, paymentId ?? null, rawBody]
  );

  if ((body.event === "payment.captured" || body.event === "order.paid") && orderId && paymentId) {
    const row = await dbQueryOne<{
      data: {
        outcome: string;
        bookingId: string;
        ticketCode?: string;
        phone?: string;
        refundId?: string;
        amountInr?: number;
      };
    }>(`select public.rpc_confirm_paid_booking($1, $2, '[]'::jsonb) as data`, [orderId, paymentId]);

    const res = row?.data;
    if (res?.outcome === "CONFIRMED" && res.phone && res.ticketCode) {
      await enqueueWhatsAppNotification({
        toE164: res.phone,
        eventType: "BOOKING_CONFIRMED",
        dedupeKey: `confirmed:${res.bookingId}`,
        text: `You're on the teamsheet! WEFOOTBALLIN' Pass: ${res.ticketCode}. Ticket: ${env.NEXT_PUBLIC_APP_URL}/passes/${res.ticketCode}`,
      });
    } else if (res?.outcome === "OVERBOOKED_REFUNDED" && res.refundId) {
      try {
        const rzpRefund = await issueRazorpayRefund({
          paymentId,
          amountInr: res.amountInr ?? 0,
          reason: "OVERBOOK_COMPENSATION",
          bookingId: res.bookingId,
        });
        await pool.query(
          `update public.refunds set status = 'PROCESSED', razorpay_refund_id = $2, processed_at = now() where id = $1`,
          [res.refundId, rzpRefund.id]
        );
      } catch (refundErr) {
        await pool.query(
          `update public.refunds set status = 'FAILED', attempts = 1, last_error = $2 where id = $1`,
          [res.refundId, refundErr instanceof Error ? refundErr.message : "Refund fail"]
        );
      }
    }
  }

  if (body.event === "payment.failed" && orderId) {
    const row = await dbQueryOne<{ game_id: string }>(
      `update public.bookings
          set status = 'EXPIRED', hold_expires_at = now()
        where razorpay_order_id = $1 and status = 'HOLD'
       returning game_id`,
      [orderId]
    );
    if (row?.game_id) {
      await pool.query(`select public.fn_reap_and_count_occupied($1)`, [row.game_id]);
    }
  }

  if (body.event === "refund.processed" && body.payload?.refund?.entity?.id) {
    await pool.query(
      `update public.refunds set status = 'PROCESSED', processed_at = now() where razorpay_refund_id = $1`,
      [body.payload.refund.entity.id]
    );
  }

  return NextResponse.json({ ok: true, requestId, processed: body.event });
});
