import { dbQuery, dbQueryOne, getDbPool } from "@/lib/db";
import { getEnv, isDatabaseConfigured, isRazorpayConfigured } from "@/lib/env";
import { getRazorpayClient, issueRazorpayRefund } from "@/lib/server/razorpay";
import { getWhatsAppAdapter } from "@/lib/whatsapp/adapter";
import { dispatchOutboxRow } from "@/lib/whatsapp/outbox";

export async function runScheduledReconciliation() {
  if (!isDatabaseConfigured()) {
    return { skipped: true, reason: "Database unconfigured" };
  }

  const pool = getDbPool();
  const summary = {
    reconciledOrders: 0,
    expiredHolds: 0,
    expiredWaitlist: 0,
    outboxRetried: 0,
    whatsyHealthy: true,
  };

  const staleHolds = await dbQuery<{ id: string; game_id: string; razorpay_order_id: string | null }>(
    `select id, game_id, razorpay_order_id
       from public.bookings
      where status = 'HOLD' and created_at < now() - interval '12 minutes'
      limit 25`
  );

  const affectedGames = new Set<string>();

  for (const hold of staleHolds) {
    affectedGames.add(hold.game_id);
    if (hold.razorpay_order_id && isRazorpayConfigured()) {
      try {
        const payments = await getRazorpayClient().orders.fetchPayments(hold.razorpay_order_id);
        const captured = (payments.items ?? []).find((p) => p.status === "captured");
        if (captured) {
          const res = await dbQueryOne<{ out: { outcome?: string; refundId?: string; bookingId?: string; amountInr?: number } }>(
            `select public.rpc_confirm_paid_booking($1, $2, '[]'::jsonb) as out`,
            [hold.razorpay_order_id, captured.id]
          );
          const out = res?.out ?? {};
          if (out.outcome === "OVERBOOKED_REFUNDED" && out.refundId) {
            await issueRazorpayRefund({
              paymentId: captured.id,
              amountInr: out.amountInr ?? 0,
              reason: "OVERBOOK_COMPENSATION",
              bookingId: out.bookingId ?? hold.id,
            });
          }
          summary.reconciledOrders++;
          continue;
        }
      } catch (err) {
        console.error("Reconcile Razorpay order error:", err);
      }
    }
    summary.expiredHolds++;
  }

  for (const gameId of Array.from(affectedGames)) {
    await pool.query(`select public.fn_reap_and_count_occupied($1)`, [gameId]);
  }

  const expWait = await dbQuery<{ id: string }>(
    `update public.waitlist_entries
        set status = 'EXPIRED'
      where status = 'OFFERED' and offer_expires_at < now()
     returning id`
  );
  summary.expiredWaitlist = expWait.length;

  const outboxRows = await dbQuery<{ id: string }>(
    `select id from public.notification_outbox
      where status in ('PENDING', 'RETRYING') and next_retry_at <= now()
      limit 20`
  );
  for (const row of outboxRows) {
    await dispatchOutboxRow(row.id);
    summary.outboxRetried++;
  }

  if (getEnv().WHATSAPP_PROVIDER === "whatsy") {
    const h = await getWhatsAppAdapter().healthCheck();
    summary.whatsyHealthy = h.ok;
  }

  return summary;
}
