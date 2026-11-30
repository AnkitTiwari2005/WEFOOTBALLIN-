import { NextResponse } from "next/server";
import { getEnv, isRazorpayConfigured } from "@/lib/env";
import { generateSecureToken } from "@/lib/server/crypto";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";
import { issueRazorpayRefund } from "@/lib/server/razorpay";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseServer } from "@/lib/supabase/server";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("passes.cancel", async (_req, { requestId, params }) => {
  const ticketCode = params?.ticketCode?.trim().toUpperCase();
  if (!ticketCode) {
    throw new AppError("ERR_VALIDATION", "Ticket code is required.", 400);
  }

  const ssr = getSupabaseServer();
  const authRes = ssr ? await ssr.auth.getUser() : { data: { user: null } };
  const user = authRes.data.user;
  if (!user) {
    throw new AppError("ERR_UNAUTHORIZED", "Sign in to release your match pass.", 401);
  }

  const db = getSupabaseAdmin();
  const { data: profile } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = profile?.role === "ops_admin";

  const offerToken = generateSecureToken(24);
  const { data, error } = await db.rpc("rpc_cancel_booking_and_promote", {
    p_ticket_code: ticketCode,
    p_actor_user_id: user.id,
    p_is_admin: isAdmin,
    p_offer_token: offerToken,
  });

  if (error) {
    throw mapPostgresError(error);
  }

  const res = data as {
    bookingId: string;
    refundInr: number;
    refundId?: string | null;
    waitlistPromotedPhone?: string | null;
    waitlistOfferToken?: string | null;
    gameTitle: string;
  };

  if (res.refundInr > 0 && res.refundId && isRazorpayConfigured()) {
    const { data: refundRow } = await db
      .from("refunds")
      .select("razorpay_payment_id")
      .eq("id", res.refundId)
      .maybeSingle();

    if (refundRow?.razorpay_payment_id) {
      try {
        const rzpRefund = await issueRazorpayRefund({
          paymentId: refundRow.razorpay_payment_id,
          amountInr: res.refundInr,
          reason: "USER_CANCEL",
          bookingId: res.bookingId,
        });
        await db
          .from("refunds")
          .update({ status: "PROCESSED", razorpay_refund_id: rzpRefund.id, processed_at: new Date().toISOString() })
          .eq("id", res.refundId);
      } catch (err) {
        await db
          .from("refunds")
          .update({ status: "FAILED", attempts: 1, last_error: err instanceof Error ? err.message : "Refund fail" })
          .eq("id", res.refundId);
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
