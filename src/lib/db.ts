import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { getDatabaseUrl, isDatabaseConfigured } from "@/lib/env";
import { AppError } from "@/lib/server/errors";

let pool: Pool | null = null;

/**
 * Lazy singleton pg.Pool configured for Fluid Compute & Prisma Postgres direct/pooled caps.
 */
export function getDbPool(): Pool {
  if (!isDatabaseConfigured()) {
    throw new AppError("ERR_SERVICE_UNCONFIGURED", "Database URL is not configured.", 503);
  }
  if (!pool) {
    const connStr = getDatabaseUrl();
    const isDirectPrisma = connStr.includes("db.prisma.io") && !connStr.includes("pooled.db.prisma.io");
    pool = new Pool({
      connectionString: connStr,
      // Direct db.prisma.io Free/Starter allows max 5 user connections per instance.
      max: isDirectPrisma ? 3 : 10,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 8_000,
      ssl: connStr.includes("localhost") ? false : { rejectUnauthorized: false },
    });
    try {
      attachDatabasePool(pool);
    } catch {
      // Safe no-op outside Vercel Fluid Compute
    }
  }
  return pool;
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const res = await getDbPool().query<T>(sql, params);
  return res.rows;
}

export async function dbQueryOne<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await dbQuery<T>(sql, params);
  return rows[0] ?? null;
}

export async function withDbTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getDbPool().connect();
  try {
    await client.query("begin");
    const out = await fn(client);
    await client.query("commit");
    return out;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
