import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("https://wefootballin.in"),

  DATABASE_URL: z.string().optional().default(""),
  DATABASE_URL_POOLED: z.string().optional().default(""),

  NEXT_PUBLIC_RAZORPAY_KEY_ID: z.string().optional().default(""),
  RAZORPAY_KEY_SECRET: z.string().optional().default(""),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(""),

  QR_SIGNING_SECRET: z.string().optional().default(""),
  PENALTY_SIGNING_SECRET: z.string().optional().default(""),
  AUTH_OTP_SECRET: z.string().optional().default(""),

  UPSTASH_REDIS_REST_URL: z.string().optional().default(""),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional().default(""),

  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional().default(""),
  TURNSTILE_SECRET_KEY: z.string().optional().default(""),

  WHATSAPP_PROVIDER: z.enum(["mock", "whatsy", "meta"]).default("mock"),
  WHATSY_BASE_URL: z.string().optional().default(""),
  WHATSY_API_KEY: z.string().optional().default(""),
  WHATSY_WEBHOOK_SECRET: z.string().optional().default(""),
  META_WA_PHONE_NUMBER_ID: z.string().optional().default(""),
  META_WA_ACCESS_TOKEN: z.string().optional().default(""),
  OPS_ALERT_WHATSAPP: z.string().optional().default(""),

  RESEND_API_KEY: z.string().optional().default(""),
  RESEND_FROM_EMAIL: z.string().default("WEFOOTBALLIN' <noreply@wefootballin.in>"),
  OPS_ALERT_EMAIL: z.string().default("ops@wefootballin.in"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getEnv(): ServerEnv {
  if (!cachedEnv) {
    cachedEnv = serverEnvSchema.parse(process.env);
  }
  return cachedEnv;
}

export function isDatabaseConfigured(): boolean {
  const e = getEnv();
  return Boolean(e.DATABASE_URL_POOLED || e.DATABASE_URL);
}

export function getDatabaseUrl(): string {
  const e = getEnv();
  return e.DATABASE_URL_POOLED || e.DATABASE_URL;
}

export function isRazorpayConfigured(): boolean {
  const e = getEnv();
  return Boolean(e.NEXT_PUBLIC_RAZORPAY_KEY_ID && e.RAZORPAY_KEY_SECRET);
}

export function isRedisConfigured(): boolean {
  const e = getEnv();
  return Boolean(e.UPSTASH_REDIS_REST_URL && e.UPSTASH_REDIS_REST_TOKEN);
}

export function getQrSecret(): string {
  const e = getEnv();
  if (e.QR_SIGNING_SECRET) return e.QR_SIGNING_SECRET;
  if (e.NODE_ENV === "production") {
    throw new Error("QR_SIGNING_SECRET must be set in production");
  }
  return "dev-only-qr-signing-secret-change-in-prod";
}

export function getPenaltySecret(): string {
  const e = getEnv();
  if (e.PENALTY_SIGNING_SECRET) return e.PENALTY_SIGNING_SECRET;
  if (e.NODE_ENV === "production") {
    throw new Error("PENALTY_SIGNING_SECRET must be set in production");
  }
  return "dev-only-penalty-signing-secret-change-in-prod";
}

export function getAuthOtpSecret(): string {
  const e = getEnv();
  if (e.AUTH_OTP_SECRET) return e.AUTH_OTP_SECRET;
  if (e.QR_SIGNING_SECRET) return e.QR_SIGNING_SECRET;
  if (e.NODE_ENV === "production") {
    throw new Error("AUTH_OTP_SECRET must be set in production");
  }
  return "dev-only-auth-otp-secret-change-in-prod";
}
