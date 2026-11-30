import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/server/errors";

export async function verifyTurnstileToken(token: string | undefined, remoteIp?: string): Promise<void> {
  const secret = getEnv().TURNSTILE_SECRET_KEY;
  if (!secret) {
    // Turnstile not configured yet — skip silently in dev/early staging.
    return;
  }
  if (!token) {
    throw new AppError("ERR_TURNSTILE_FAILED", "Please complete the human check before submitting.", 400);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (remoteIp) body.set("remoteip", remoteIp);

    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: controller.signal,
    });
    const data = (await res.json()) as { success?: boolean };
    if (!data.success) {
      throw new AppError("ERR_TURNSTILE_FAILED", "Bot verification failed. Refresh and try again.", 403);
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("ERR_UPSTREAM_ERROR", "Verification check timed out. Please retry.", 503, { retryable: true });
  } finally {
    clearTimeout(timeout);
  }
}
