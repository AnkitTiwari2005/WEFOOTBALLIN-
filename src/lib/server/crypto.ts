import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { getPenaltySecret, getQrSecret } from "@/lib/env";

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function generateTicketCode(): string {
  const bytes = randomBytes(4);
  let alpha = "";
  for (let i = 0; i < 4; i++) {
    alpha += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  const num = 1000 + (randomBytes(2).readUInt16BE(0) % 9000);
  return `WF-${alpha}-${num}`;
}

export function generateSecureToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function signQrPayload(ticketCode: string, gameId: string, secretOverride?: string): string {
  const secret = secretOverride ?? getQrSecret();
  return createHmac("sha256", secret).update(`${ticketCode}:${gameId}`).digest("base64url");
}

export function verifyQrPayload(
  ticketCode: string,
  gameId: string,
  providedHmac: string,
  secretOverride?: string
): boolean {
  const expected = signQrPayload(ticketCode, gameId, secretOverride);
  return constantTimeEquals(expected, providedHmac);
}

export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  secret: string;
}): boolean {
  const digest = createHmac("sha256", params.secret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");
  return constantTimeEquals(digest, params.signature);
}

export function verifyRazorpayWebhookSignature(params: {
  rawBody: string;
  signature: string;
  webhookSecret: string;
}): boolean {
  const digest = createHmac("sha256", params.webhookSecret).update(params.rawBody).digest("hex");
  return constantTimeEquals(digest, params.signature);
}

/**
 * Signs a Penalty Shootout session token on round start and validates that
 * enough wall-clock flight time elapsed before claiming TOPBINS50.
 */
export function signPenaltySession(nonce: string, issuedAtMs: number, secretOverride?: string): string {
  const payload = `${nonce}.${issuedAtMs}`;
  const sig = createHmac("sha256", secretOverride ?? getPenaltySecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyPenaltySession(
  token: string,
  nowMs = Date.now(),
  minElapsedMs = 1800,
  maxAgeMs = 30 * 60 * 1000,
  secretOverride?: string
): { valid: boolean; nonce?: string; reason?: string } {
  const parts = token.split(".");
  if (parts.length !== 3) return { valid: false, reason: "Malformed session token." };
  const [nonce, issuedStr, providedSig] = parts;
  const issuedAtMs = Number(issuedStr);
  if (!nonce || !Number.isFinite(issuedAtMs)) {
    return { valid: false, reason: "Invalid session timestamp." };
  }
  const expectedSig = createHmac("sha256", secretOverride ?? getPenaltySecret())
    .update(`${nonce}.${issuedAtMs}`)
    .digest("base64url");

  if (!constantTimeEquals(expectedSig, providedSig)) {
    return { valid: false, reason: "Tampered penalty session signature." };
  }
  const elapsed = nowMs - issuedAtMs;
  if (elapsed < minElapsedMs) {
    return { valid: false, reason: "Shootout completed too fast to be human play." };
  }
  if (elapsed > maxAgeMs) {
    return { valid: false, reason: "Penalty session expired. Play a fresh round!" };
  }
  return { valid: true, nonce };
}
