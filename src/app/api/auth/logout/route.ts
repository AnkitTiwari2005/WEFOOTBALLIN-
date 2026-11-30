import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDbPool } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/env";
import { hashSessionToken, SESSION_COOKIE_NAME } from "@/lib/server/auth";

export async function POST() {
  const token = cookies().get(SESSION_COOKIE_NAME)?.value;
  if (token && isDatabaseConfigured()) {
    await getDbPool().query(`delete from public.user_sessions where token_hash = $1`, [hashSessionToken(token)]);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE_NAME);
  return res;
}
