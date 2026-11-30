import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { getEnv, isRedisConfigured } from "@/lib/env";
import { AppError } from "@/lib/server/errors";

export type RateScope = "otp" | "booking_hold" | "inquiry" | "penalty" | "waitlist";

const LIMITS: Record<RateScope, { requests: number; windowMs: number; windowText: `${number} ${"s" | "m" | "h"}` }> = {
  otp: { requests: 5, windowMs: 10 * 60_000, windowText: "10 m" },
  booking_hold: { requests: 10, windowMs: 5 * 60_000, windowText: "5 m" },
  inquiry: { requests: 6, windowMs: 15 * 60_000, windowText: "15 m" },
  penalty: { requests: 12, windowMs: 60 * 60_000, windowText: "1 h" },
  waitlist: { requests: 8, windowMs: 10 * 60_000, windowText: "10 m" },
};

// Local fallback store used strictly in dev/test when Upstash Redis isn't provisioned yet.
const localBuckets = new Map<string, { count: number; resetAt: number }>();
let cachedLimiters: Map<RateScope, Ratelimit> | null = null;

function getRedisLimiter(scope: RateScope): Ratelimit | null {
  if (!isRedisConfigured()) return null;
  if (!cachedLimiters) {
    const env = getEnv();
    const redis = new Redis({
      url: env.UPSTASH_REDIS_REST_URL,
      token: env.UPSTASH_REDIS_REST_TOKEN,
    });
    cachedLimiters = new Map();
    (Object.keys(LIMITS) as RateScope[]).forEach((k) => {
      cachedLimiters!.set(
        k,
        new Ratelimit({
          redis,
          limiter: Ratelimit.slidingWindow(LIMITS[k].requests, LIMITS[k].windowText),
          prefix: `wf:rl:${k}`,
        })
      );
    });
  }
  return cachedLimiters.get(scope) ?? null;
}

export function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "127.0.0.1";
}

export async function enforceRateLimit(scope: RateScope, identifier: string): Promise<void> {
  const limiter = getRedisLimiter(scope);
  if (limiter) {
    const res = await limiter.limit(identifier);
    if (!res.success) {
      throw new AppError(
        "ERR_RATE_LIMITED",
        "Too many requests right now. Please wait a moment and try again.",
        429,
        { retryable: true, meta: { resetAt: res.reset } }
      );
    }
    return;
  }

  // Fallback local sliding bucket (per-instance dev only)
  const cfg = LIMITS[scope];
  const now = Date.now();
  const key = `${scope}:${identifier}`;
  const entry = localBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    localBuckets.set(key, { count: 1, resetAt: now + cfg.windowMs });
    return;
  }
  if (entry.count >= cfg.requests) {
    throw new AppError(
      "ERR_RATE_LIMITED",
      "Too many requests right now. Please wait a moment and try again.",
      429,
      { retryable: true }
    );
  }
  entry.count += 1;
}
