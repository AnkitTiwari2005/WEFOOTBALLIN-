import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("https://wefootballin.in"),

  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional().default(""),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(""),

  NEXT_PUBLIC_RAZORPAY_KEY_ID: z.string().optional().default(""),
  RAZORPAY_KEY_SECRET: z.string().optional().default(""),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(""),

  QR_SIGNING_SECRET: z.string().optional().default(""),
  PENALTY_SIGNING_SECRET: z.string().optional().default(""),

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

export function isSupabaseConfigured(): boolean {
  const e = getEnv();
  return Boolean(e.NEXT_PUBLIC_SUPABASE_URL && e.NEXT_PUBLIC_SUPABASE_ANON_KEY && e.SUPABASE_SERVICE_ROLE_KEY);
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
