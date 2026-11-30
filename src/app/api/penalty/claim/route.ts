import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { verifyPenaltySession } from "@/lib/server/crypto";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseServer } from "@/lib/supabase/server";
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

  if (isSupabaseConfigured()) {
    const db = getSupabaseAdmin();
    const ssr = getSupabaseServer();
    const authRes = ssr ? await ssr.auth.getUser() : { data: { user: null } };
    const userId = authRes.data.user?.id ?? null;

    await db
      .from("penalty_unlocks")
      .upsert(
        {
          user_id: userId,
          session_nonce: check.nonce,
          round_goals: input.roundGoals,
          streak: input.streak,
          promo_code: "TOPBINS50",
        },
        { onConflict: "session_nonce", ignoreDuplicates: true }
      );

    if (userId) {
      const { data: prof } = await db
        .from("profiles")
        .select("best_penalty_streak")
        .eq("id", userId)
        .maybeSingle();
      if (prof && input.streak > (prof.best_penalty_streak ?? 0)) {
        await db.from("profiles").update({ best_penalty_streak: input.streak }).eq("id", userId);
      }
    }
  }

  return NextResponse.json({
    ok: true,
    requestId,
    promoCode: "TOPBINS50",
    discountInr: 50,
  });
});
