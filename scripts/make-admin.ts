import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { normalizePhoneE164 } from "../src/lib/validators/common";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const eq = line.indexOf("=");
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^"|"$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

async function main() {
  loadEnvLocal();
  const rawPhone = process.argv[2];
  const roleArg = (process.argv[3] ?? "ops_admin") as "ops_admin" | "host" | "player";
  const displayName = process.argv[4];

  if (!rawPhone || !["ops_admin", "host", "player"].includes(roleArg)) {
    console.error("Usage: npx tsx scripts/make-admin.ts <phone> [ops_admin|host|player] [full_name]");
    process.exit(1);
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is not set in environment or .env.local");
    process.exit(1);
  }

  const phoneE164 = normalizePhoneE164(rawPhone);
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes("localhost") ? undefined : { rejectUnauthorized: false },
  });

  try {
    const existing = await pool.query<{ id: string; full_name: string; role: string }>(
      `select id, full_name, role from public.profiles where phone_e164 = $1`,
      [phoneE164]
    );

    if (existing.rows[0]) {
      const updated = await pool.query<{ id: string; full_name: string; role: string }>(
        `update public.profiles
            set role = $2::user_role,
                phone_verified = true,
                full_name = coalesce($3, full_name),
                updated_at = now()
          where id = $1
          returning id, full_name, role`,
        [existing.rows[0].id, roleArg, displayName ?? null]
      );
      console.log(`Updated existing profile: ${updated.rows[0].full_name} (${phoneE164}) -> role=${updated.rows[0].role}`);
    } else {
      const created = await pool.query<{ id: string; full_name: string; role: string }>(
        `insert into public.profiles (full_name, phone_e164, phone_verified, role)
         values ($1, $2, true, $3::user_role)
         returning id, full_name, role`,
        [displayName ?? "WEFOOTBALLIN Ops", phoneE164, roleArg]
      );
      console.log(`Created new profile: ${created.rows[0].full_name} (${phoneE164}) -> role=${created.rows[0].role}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("make-admin failed:", err);
  process.exit(1);
});
