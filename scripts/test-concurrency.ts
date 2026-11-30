import { randomUUID } from "crypto";
import { Pool } from "pg";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL missing");

  const pool = new Pool({ connectionString, max: 5, ssl: { rejectUnauthorized: false } });
  const testSlug = `conc-test-${Date.now()}`;
  let gameId = "";

  try {
    const venueRes = await pool.query<{ id: string }>(`select id from public.venues limit 1`);
    const venueId = venueRes.rows[0].id;

    // Create a match with capacity 6 and 5 pre-filled slots (1 spot left!)
    const gRes = await pool.query<{ id: string }>(
      `insert into public.games (
         slug, title, venue_id, host_display_name, starts_at, duration_mins, format, skill, price_inr, capacity, reserved_count
       ) values ($1, 'Concurrency Stress 5v5', $2, 'Test Host', now() + interval '5 hours', 60, '5v5', 'Casual', 399, 6, 5)
       returning id`,
      [testSlug, venueId]
    );
    gameId = gRes.rows[0].id;

    for (let i = 1; i <= 5; i++) {
      await pool.query(
        `insert into public.booking_slots (booking_id, game_id, slot_index, player_display_name, initials, position, team, is_seed)
         values (null, $1, $2, 'Seed', 'SD', 'MID', 'Volt', true)`,
        [gameId, i]
      );
    }

    // Fire 10 simultaneous holds competing for the LAST 1 spot!
    const attempts = Array.from({ length: 10 }, (_, idx) => {
      const idem = randomUUID();
      const ticket = `WF-TST${idx}-${1000 + idx}`;
      return pool
        .query(
          `select public.rpc_create_booking_hold(
             $1::uuid, $2::uuid, null, $3, $4, 'FWD'::pitch_pos, 1, 'upi'::pay_method_type, $5, 'sig'
           ) as out`,
          [idem, gameId, `Runner ${idx}`, `+91981100000${idx}`, ticket]
        )
        .then((r) => ({ ok: true as const, data: r.rows[0].out }))
        .catch((err: Error) => ({ ok: false as const, message: err.message }));
    });

    const results = await Promise.all(attempts);
    const winners = results.filter((r) => r.ok);
    const rejected = results.filter((r) => !r.ok);

    console.log("Concurrency Result -> Winners:", winners.length, "Rejected (WF409):", rejected.length);
    if (winners.length !== 1 || rejected.length !== 9) {
      throw new Error(`Expected 1 winner & 9 rejected, got ${winners.length}/${rejected.length}`);
    }

    // Test Late-UPI Overbook Auto-Refund Exception:
    // Create an expired HOLD that missed its 10m window, confirm another order, then confirm the expired order!
    const lateOrderId = `order_late_${Date.now()}`;
    const lateBook = await pool.query<{ id: string }>(
      `insert into public.bookings (
         ticket_code, qr_hmac, game_id, contact_name, contact_phone_e164,
         spots, pay_method, status, subtotal_inr, total_inr, razorpay_order_id, idempotency_key, hold_expires_at
       ) values ($1, 'sig', $2, 'Late UPI Player', '+919899999999', 1, 'upi', 'HOLD', 399, 399, $3, $4, now() - interval '2 minutes')
       returning id`,
      [`WF-LATE-${Date.now() % 10000}`, gameId, lateOrderId, randomUUID()]
    );

    const lateConfirm = await pool.query<{ out: { outcome: string; amountInr: number } }>(
      `select public.rpc_confirm_paid_booking($1, $2) as out`,
      [lateOrderId, `pay_late_${Date.now()}`]
    );
    console.log("Late-UPI Overbook Exception Outcome:", lateConfirm.rows[0].out);
    if (lateConfirm.rows[0].out.outcome !== "OVERBOOKED_REFUNDED") {
      throw new Error("Expected OVERBOOKED_REFUNDED on expired hold after capacity full!");
    }

    await pool.query(`delete from public.refunds where booking_id = $1`, [lateBook.rows[0].id]);
    console.log("ALL LIVE POSTGRES CONCURRENCY & EXCEPTION CHECKS PASSED!");
  } finally {
    if (gameId) {
      await pool.query(`delete from public.bookings where game_id = $1`, [gameId]).catch(() => {});
      await pool.query(`delete from public.games where id = $1`, [gameId]).catch(() => {});
    }
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Concurrency verification failed:", err);
  process.exit(1);
});
