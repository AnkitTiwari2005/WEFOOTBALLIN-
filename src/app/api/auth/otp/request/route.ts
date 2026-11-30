import { randomInt } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDbPool } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { hashOtpCode } from "@/lib/server/auth";
import { withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { IndianPhoneSchema } from "@/lib/validators/common";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

const RequestOtpSchema = z.object({
  phone: IndianPhoneSchema,
  turnstileToken: z.string().optional(),
});

export const POST = withApiHandler("auth.otp.request", async (req, { requestId }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("otp", ip);

  const raw = await req.json().catch(() => null);
  const input = RequestOtpSchema.parse(raw);

  await verifyTurnstileToken(input.turnstileToken, ip);
  await enforceRateLimit("otp", input.phone);

  const code = String(randomInt(100000, 999999));
  const codeHash = hashOtpCode(input.phone, code);

  await getDbPool().query(
    `insert into public.auth_otps (phone_e164, code_hash, expires_at)
     values ($1, $2, now() + interval '5 minutes')`,
    [input.phone, codeHash]
  );

  await enqueueWhatsAppNotification({
    toE164: input.phone,
    eventType: "WHATSAPP_OTP",
    dedupeKey: `otp:${input.phone}:${codeHash.slice(0, 12)}:${Date.now()}`,
    text: `Your WEFOOTBALLIN' verification code is ${code}. Valid for 5 minutes. Never share this code.`,
  });

  const isMockProvider = getEnv().WHATSAPP_PROVIDER === "mock";

  return NextResponse.json({
    ok: true,
    requestId,
    sentVia: isMockProvider ? "mock" : "whatsapp",
    // Only exposed while WHATSAPP_PROVIDER=mock so QA/dev can complete OTP before Whatsy is plugged in.
    ...(isMockProvider ? { mockOtpPreview: code } : {}),
  });
});
