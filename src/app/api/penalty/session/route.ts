import { NextResponse } from "next/server";
import { generateSecureToken, signPenaltySession } from "@/lib/server/crypto";
import { withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";

export const POST = withApiHandler("penalty.session", async (req, { requestId }) => {
  await enforceRateLimit("penalty", getClientIp(req));
  const sessionToken = signPenaltySession(generateSecureToken(12), Date.now());
  return NextResponse.json({ ok: true, requestId, sessionToken });
});
