import { getEnv, isRazorpayConfigured, isSupabaseConfigured } from "@/lib/env";
import { getRazorpayClient, issueRazorpayRefund } from "@/lib/server/razorpay";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getWhatsAppAdapter } from "@/lib/whatsapp/adapter";
import { dispatchOutboxRow } from "@/lib/whatsapp/outbox";

export async function runScheduledReconciliation() {
  if (!isSupabaseConfigured()) {
    return { skipped: true, reason: "Supabase unconfigured" };
  }

  const db = getSupabaseAdmin();
  const summary = {
    reconciledOrders: 0,
    expiredHolds: 0,
    expiredWaitlist: 0,
    outboxRetried: 0,
    whatsyHealthy: true,
  };

  // 1. Reconcile stale HOLDs (>12 mins old) against Razorpay before expiring!
  const cutoff = new Date(Date.now() - 12 * 60_000).toISOString();
  const { data: staleHolds } = await db
    .from("bookings")
    .select("id, game_id, razorpay_order_id")
    .eq("status", "HOLD")
    .lt("created_at", cutoff)
    .limit(25);

  const affectedGameIds = new Set<string>();

  for (const hold of staleHolds ?? []) {
    affectedGameIds.add(hold.game_id);
    if (hold.razorpay_order_id && isRazorpayConfigured()) {
      try {
        const rzp = getRazorpayClient();
        const payments = await rzp.orders.fetchPayments(hold.razorpay_order_id);
        const captured = (payments.items ?? []).find((p) => p.status === "captured");
        if (captured) {
          const { data: res } = await db.rpc("rpc_confirm_paid_booking", {
            p_razorpay_order_id: hold.razorpay_order_id,
            p_razorpay_payment_id: captured.id,
            p_slots_json: [],
          });
          const outcome = (res as { outcome?: string; refundId?: string; bookingId?: string; amountInr?: number }) ?? {};
          if (outcome.outcome === "OVERBOOKED_REFUNDED" && outcome.refundId) {
            await issueRazorpayRefund({
              paymentId: captured.id,
              amountInr: outcome.amountInr ?? 0,
              reason: "OVERBOOK_COMPENSATION",
              bookingId: outcome.bookingId ?? hold.id,
            });
          }
          summary.reconciledOrders++;
          continue;
        }
      } catch (err) {
        console.error("Razorpay order reconciliation lookup error:", err);
      }
    }
    summary.expiredHolds++;
  }

  for (const gameId of Array.from(affectedGameIds)) {
    await db.rpc("fn_reap_and_count_occupied", { p_game_id: gameId });
  }

  // 2. Expire unclaimed waitlist offers
  const { data: expiredOffers } = await db
    .from("waitlist_entries")
    .update({ status: "EXPIRED" })
    .eq("status", "OFFERED")
    .lt("offer_expires_at", new Date().toISOString())
    .select("id");
  summary.expiredWaitlist = (expiredOffers ?? []).length;

  // 3. Retry pending / retrying notification_outbox rows
  const { data: outboxRows } = await db
    .from("notification_outbox")
    .select("id")
    .in("status", ["PENDING", "RETRYING"])
    .lte("next_retry_at", new Date().toISOString())
    .limit(20);

  for (const row of outboxRows ?? []) {
    await dispatchOutboxRow(row.id);
    summary.outboxRetried++;
  }

  // 4. Whatsy session heartbeat monitor
  const env = getEnv();
  if (env.WHATSAPP_PROVIDER === "whatsy") {
    const health = await getWhatsAppAdapter().healthCheck();
    summary.whatsyHealthy = health.ok;
    if (!health.ok) {
      console.error("ALERT: Whatsy WhatsApp session health check failed:", health.detail);
    }
  }

  return summary;
}
