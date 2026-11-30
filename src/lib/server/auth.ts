import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { dbQueryOne, getDbPool } from "@/lib/db";
import { getAuthOtpSecret, isDatabaseConfigured } from "@/lib/env";

export const SESSION_COOKIE_NAME = "wf_session";
const SESSION_TTL_DAYS = 30;

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  phoneE164: string | null;
  phoneVerified: boolean;
  role: "player" | "host" | "ops_admin";
  bestPenaltyStreak: number;
}

export function hashOtpCode(phoneE164: string, code: string): string {
  return createHash("sha256")
    .update(`${phoneE164}:${code}:${getAuthOtpSecret()}`)
    .digest("hex");
}

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256")
    .update(`${rawToken}:${getAuthOtpSecret()}`)
    .digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

export async function getSessionUser(): Promise<AuthenticatedUser | null> {
  if (!isDatabaseConfigured()) return null;
  let token: string | undefined;
  try {
    token = cookies().get(SESSION_COOKIE_NAME)?.value;
  } catch {
    return null;
  }
  if (!token) return null;

  const tokenHash = hashSessionToken(token);
  const row = await dbQueryOne<{
    id: string;
    full_name: string;
    phone_e164: string | null;
    phone_verified: boolean;
    role: "player" | "host" | "ops_admin";
    best_penalty_streak: number;
  }>(
    `select p.id, p.full_name, p.phone_e164, p.phone_verified, p.role, p.best_penalty_streak
       from public.user_sessions s
       join public.profiles p on p.id = s.user_id
      where s.token_hash = $1
        and s.expires_at > now()
      limit 1`,
    [tokenHash]
  );

  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    phoneE164: row.phone_e164,
    phoneVerified: row.phone_verified,
    role: row.role,
    bestPenaltyStreak: row.best_penalty_streak,
  };
}

export async function createUserSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await getDbPool().query(
    `insert into public.user_sessions (user_id, token_hash, expires_at) values ($1, $2, $3)`,
    [userId, tokenHash, expiresAt.toISOString()]
  );

  return { token, expiresAt };
}

export function setSessionCookie(res: { cookies: { set: Function } }, token: string, expiresAt: Date) {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}
