import { NextResponse } from "next/server";
import { dbQueryOne, getDbPool } from "@/lib/db";
import { getEnv, isRazorpayConfigured } from "@/lib/env";
import { getSessionUser } from "@/lib/server/auth";
import { generateSecureToken } from "@/lib/server/crypto";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";
import { issueRazorpayRefund } from "@/lib/server/razorpay";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("passes.cancel", async (_req, { requestId, params }) => {
  const ticketCode = params?.ticketCode?.trim().toUpperCase();
  if (!ticketCode) throw new AppError("ERR_VALIDATION", "Ticket code is required.", 400);

  const user = await getSessionUser();
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Sign in via WhatsApp OTP to release your match pass.", 401);

  const isAdmin = user.role === "ops_admin";
  const offerToken = generateSecureToken(24);
  const pool = getDbPool();

  let res: {
    bookingId: string;
    refundInr: number;
    refundId?: string | null;
    waitlistPromotedPhone?: string | null;
    waitlistOfferToken?: string | null;
    gameTitle: string;
  };

  try {
    const row = await dbQueryOne<{ data: typeof res }>(
      `select public.rpc_cancel_booking_and_promote($1, $2, $3, $4) as data`,
      [ticketCode, user.id, isAdmin, offerToken]
    );
    if (!row) throw new Error("Empty cancel RPC result");
    res = row.data;
  } catch (err) {
    throw mapPostgresError(err as { message?: string; code?: string });
  }

  if (res.refundInr > 0 && res.refundId && isRazorpayConfigured()) {
    const refundRow = await dbQueryOne<{ razorpay_payment_id: string | null }>(
      `select razorpay_payment_id from public.refunds where id = $1`,
      [res.refundId]
    );
    if (refundRow?.razorpay_payment_id) {
      try {
        const rzpRefund = await issueRazorpayRefund({
          paymentId: refundRow.razorpay_payment_id,
          amountInr: res.refundInr,
          reason: "USER_CANCEL",
          bookingId: res.bookingId,
        });
        await pool.query(
          `update public.refunds set status = 'PROCESSED', razorpay_refund_id = $2, processed_at = now() where id = $1`,
          [res.refundId, rzpRefund.id]
        );
      } catch (err) {
        await pool.query(
          `update public.refunds set status = 'FAILED', attempts = 1, last_error = $2 where id = $1`,
          [res.refundId, err instanceof Error ? err.message : "Refund fail"]
        );
      }
    }
  }

  if (res.waitlistPromotedPhone && res.waitlistOfferToken) {
    const claimUrl = `${getEnv().NEXT_PUBLIC_APP_URL}/claim/${res.waitlistOfferToken}`;
    await enqueueWhatsAppNotification({
      toE164: res.waitlistPromotedPhone,
      eventType: "WAITLIST_OFFER",
      dedupeKey: `waitlist:${res.waitlistOfferToken}`,
      text: `Spot opened at ${res.gameTitle}! You have 20 mins to claim it: ${claimUrl}`,
    });
  }

  return NextResponse.json({
    ok: true,
    requestId,
    refundInr: res.refundInr,
    waitlistNotified: Boolean(res.waitlistPromotedPhone),
  });
});
