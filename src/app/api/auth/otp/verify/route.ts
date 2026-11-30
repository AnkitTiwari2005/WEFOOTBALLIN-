import { NextResponse } from "next/server";
import { z } from "zod";
import { withDbTransaction } from "@/lib/db";
import { createUserSession, hashOtpCode, safeEqualHex, setSessionCookie } from "@/lib/server/auth";
import { verifyPenaltySession } from "@/lib/server/crypto";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { IndianPhoneSchema } from "@/lib/validators/common";

const VerifyOtpSchema = z.object({
  phone: IndianPhoneSchema,
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code."),
  fullName: z.string().trim().min(2).max(60).optional(),
  bestPenaltyStreak: z.number().int().min(0).max(50).optional(),
  penaltySessionToken: z.string().optional(),
  penaltyGoals: z.number().int().min(0).max(5).optional(),
});

export const POST = withApiHandler("auth.otp.verify", async (req, { requestId }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("otp", ip);

  const raw = await req.json().catch(() => null);
  const input = VerifyOtpSchema.parse(raw);

  const user = await withDbTransaction(async (client) => {
    const otpRes = await client.query<{ id: string; code_hash: string; attempts: number }>(
      `select id, code_hash, attempts
         from public.auth_otps
        where phone_e164 = $1
          and consumed_at is null
          and expires_at > now()
        order by created_at desc
        limit 1
        for update`,
      [input.phone]
    );

    const otp = otpRes.rows[0];
    if (!otp) {
      throw new AppError("ERR_UNAUTHORIZED", "Verification code expired or not found. Request a new code.", 401);
    }
    if (otp.attempts >= 5) {
      throw new AppError("ERR_RATE_LIMITED", "Too many wrong attempts. Request a new OTP.", 429);
    }

    const candidateHash = hashOtpCode(input.phone, input.code);
    if (!safeEqualHex(otp.code_hash, candidateHash)) {
      await client.query(`update public.auth_otps set attempts = attempts + 1 where id = $1`, [otp.id]);
      throw new AppError("ERR_UNAUTHORIZED", "Incorrect OTP code. Please check and try again.", 401);
    }

    await client.query(`update public.auth_otps set consumed_at = now() where id = $1`, [otp.id]);

    const existing = await client.query<{
      id: string;
      full_name: string;
      phone_e164: string;
      phone_verified: boolean;
      role: "player" | "host" | "ops_admin";
      best_penalty_streak: number;
    }>(
      `select id, full_name, phone_e164, phone_verified, role, best_penalty_streak
         from public.profiles where phone_e164 = $1 for update`,
      [input.phone]
    );

    let profile = existing.rows[0];
    if (!profile) {
      const inserted = await client.query<{
        id: string;
        full_name: string;
        phone_e164: string;
        phone_verified: boolean;
        role: "player" | "host" | "ops_admin";
        best_penalty_streak: number;
      }>(
        `insert into public.profiles (full_name, phone_e164, phone_verified, best_penalty_streak)
         values ($1, $2, true, $3)
         returning id, full_name, phone_e164, phone_verified, role, best_penalty_streak`,
        [input.fullName || `Player ${input.phone.slice(-4)}`, input.phone, input.bestPenaltyStreak ?? 0]
      );
      profile = inserted.rows[0];
    } else {
      const nextStreak = Math.max(profile.best_penalty_streak, input.bestPenaltyStreak ?? 0);
      await client.query(
        `update public.profiles
            set phone_verified = true,
                full_name = coalesce(nullif($2, ''), full_name),
                best_penalty_streak = $3,
                updated_at = now()
          where id = $1`,
        [profile.id, input.fullName ?? "", nextStreak]
      );
      profile.best_penalty_streak = nextStreak;
    }

    // Link pre-login Penalty Shootout TOPBINS50 reward cleanly to verified user profile!
    if (input.penaltySessionToken) {
      const check = verifyPenaltySession(input.penaltySessionToken, Date.now(), 1000, 24 * 60 * 60 * 1000);
      if (check.valid && check.nonce) {
        await client.query(
          `insert into public.penalty_unlocks (user_id, phone_e164, session_nonce, round_goals, streak, promo_code)
           values ($1, $2, $3, $4, $5, 'TOPBINS50')
           on conflict (session_nonce) do update
             set user_id = coalesce(public.penalty_unlocks.user_id, excluded.user_id),
                 phone_e164 = coalesce(public.penalty_unlocks.phone_e164, excluded.phone_e164)`,
          [profile.id, input.phone, check.nonce, input.penaltyGoals ?? 4, input.bestPenaltyStreak ?? 3]
        );
      }
    }

    await client.query(
      `update public.bookings set user_id = $1 where contact_phone_e164 = $2 and user_id is null`,
      [profile.id, input.phone]
    );
    await client.query(
      `update public.waitlist_entries set user_id = $1 where phone_e164 = $2 and user_id is null`,
      [profile.id, input.phone]
    );

    return {
      id: profile.id,
      fullName: profile.full_name,
      phoneE164: profile.phone_e164,
      phoneVerified: true,
      role: profile.role,
      bestPenaltyStreak: profile.best_penalty_streak,
    };
  });

  const session = await createUserSession(user.id);
  const res = NextResponse.json({ ok: true, requestId, user });
  setSessionCookie(res, session.token, session.expiresAt);
  return res;
});
