import { NextResponse } from "next/server";
import { getDbPool } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/env";
import { getSessionUser } from "@/lib/server/auth";
import { verifyPenaltySession } from "@/lib/server/crypto";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { PenaltyClaimInputSchema } from "@/lib/validators/common";

export const POST = withApiHandler("penalty.claim", async (req, { requestId }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("penalty", ip);

  const raw = await req.json().catch(() => null);
  const input = PenaltyClaimInputSchema.parse(raw);
  await verifyTurnstileToken(input.turnstileToken, ip);

  if (input.roundGoals < 4 && input.streak < 3) {
    throw new AppError("ERR_VALIDATION", "Score 4/5 or reach a 3-goal streak to unlock TOPBINS50.", 400);
  }

  const check = verifyPenaltySession(input.sessionToken);
  if (!check.valid || !check.nonce) {
    throw new AppError("ERR_FORBIDDEN", check.reason ?? "Invalid penalty session.", 403);
  }

  if (isDatabaseConfigured()) {
    const user = await getSessionUser();
    const pool = getDbPool();
    await pool.query(
      `insert into public.penalty_unlocks (user_id, phone_e164, session_nonce, round_goals, streak, promo_code)
       values ($1, $2, $3, $4, $5, 'TOPBINS50')
       on conflict (session_nonce) do nothing`,
      [user?.id ?? null, user?.phoneE164 ?? null, check.nonce, input.roundGoals, input.streak]
    );

    if (user) {
      await pool.query(
        `update public.profiles
            set best_penalty_streak = greatest(best_penalty_streak, $2),
                penalty_goals = penalty_goals + $3,
                updated_at = now()
          where id = $1`,
        [user.id, input.streak, input.roundGoals]
      );
    }
  }

  return NextResponse.json({
    ok: true,
    requestId,
    promoCode: "TOPBINS50",
    discountInr: 50,
  });
});
