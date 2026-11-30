import fs from "fs";
import path from "path";
import { Pool } from "pg";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const pool = new Pool({ connectionString, max: 2, ssl: { rejectUnauthorized: false } });
  const files = [
    path.resolve("db/migrations/0001_schema.sql"),
    path.resolve("db/migrations/0002_rpcs.sql"),
    path.resolve("db/seed.sql"),
  ];

  const client = await pool.connect();
  try {
    const ver = await client.query("select version()");
    console.log("Connected:", (ver.rows[0].version as string).split(",")[0]);

    for (const file of files) {
      const sql = fs.readFileSync(file, "utf8");
      console.log("Running:", path.relative(process.cwd(), file));
      await client.query(sql);
    }

    const counts = await client.query(`
      select
        (select count(*)::int from public.venues) as venues,
        (select count(*)::int from public.games) as games,
        (select count(*)::int from public.booking_slots) as slots,
        (select count(*)::int from public.tournaments) as tournaments,
        (select count(*)::int from public.v_season_leaderboard) as leaderboard
    `);
    console.log("Database Seed Verification:", counts.rows[0]);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
