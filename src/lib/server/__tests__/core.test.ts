import { createHmac } from "crypto";
import { describe, expect, it } from "vitest";
import {
  generateTicketCode,
  signPenaltySession,
  signQrPayload,
  verifyPenaltySession,
  verifyQrPayload,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from "@/lib/server/crypto";
import { buildMatchIcs } from "@/lib/server/ics";
import {
  calculateCancellationRefund,
  calculateHostInquiryQuote,
  calculateMatchCheckoutQuote,
  formatIstMatchLabels,
} from "@/lib/server/pricing";
import { GstinSchema, normalizePhoneE164 } from "@/lib/validators/common";

describe("Indian Phone & GSTIN Normalization", () => {
  it("normalizes 10-digit, 0-prefixed, and +91 spaced Indian mobile numbers", () => {
    expect(normalizePhoneE164("9811223344")).toBe("+919811223344");
    expect(normalizePhoneE164("098112 23344")).toBe("+919811223344");
    expect(normalizePhoneE164("+91 98112-23344")).toBe("+919811223344");
  });

  it("rejects invalid Indian mobile numbers and short strings", () => {
    expect(() => normalizePhoneE164("12345678")).toThrow();
    expect(() => normalizePhoneE164("5123456789")).toThrow();
    expect(() => normalizePhoneE164("abcdefghij")).toThrow();
  });

  it("validates GSTIN format strictly", () => {
    expect(GstinSchema.parse("07AAACW1234A1Z5")).toBe("07AAACW1234A1Z5");
    expect(GstinSchema.parse("")).toBeUndefined();
    expect(() => GstinSchema.parse("INVALIDGST")).toThrow();
  });
});

describe("Pricing, Promos, Host Split & Refund Policy", () => {
  it("computes multi-spot match quote with flat promo and wallet cap", () => {
    const q = calculateMatchCheckoutQuote({
      unitPriceInr: 399,
      spots: 2,
      promo: { discountType: "FLAT_INR", value: 50, minOrderInr: 199 },
      walletBalanceInr: 200,
      useWallet: true,
    });
    expect(q).toEqual({
      subtotalInr: 798,
      discountInr: 50,
      walletUsedInr: 200,
      totalInr: 548,
    });
  });

  it("never lets promo + wallet go negative", () => {
    const q = calculateMatchCheckoutQuote({
      unitPriceInr: 299,
      spots: 1,
      promo: { discountType: "FLAT_INR", value: 500 },
      walletBalanceInr: 400,
      useWallet: true,
    });
    expect(q.discountInr).toBe(299);
    expect(q.walletUsedInr).toBe(0);
    expect(q.totalInr).toBe(0);
  });

  it("computes host Custom Kickoff Builder costs identically to frontend", () => {
    const q = calculateHostInquiryQuote({
      format: "7v7",
      durationMins: 90,
      addons: { film: true, ref: false, drinks: true },
    });
    expect(q.players).toBe(14);
    expect(q.totalInr).toBe(3900 * 1.5 + 600 + 350); // 6800
    expect(q.perPlayerInr).toBe(Math.round(6800 / 14));
  });

  it("enforces tiered cancellation refund cutoffs (6h=100%, 2-6h=50%, <2h=0%)", () => {
    const now = new Date("2026-12-01T10:00:00.000Z");
    expect(
      calculateCancellationRefund({
        startsAt: new Date("2026-12-01T18:00:00.000Z"), // 8h ahead
        now,
        totalPaidInr: 400,
        payMethod: "upi",
      })
    ).toMatchObject({ allowed: true, refundPct: 100, refundInr: 400, tier: "FULL" });

    expect(
      calculateCancellationRefund({
        startsAt: new Date("2026-12-01T13:00:00.000Z"), // 3h ahead
        now,
        totalPaidInr: 400,
        payMethod: "card",
      })
    ).toMatchObject({ allowed: true, refundPct: 50, refundInr: 200, tier: "PARTIAL" });

    expect(
      calculateCancellationRefund({
        startsAt: new Date("2026-12-01T11:00:00.000Z"), // 1h ahead
        now,
        totalPaidInr: 400,
        payMethod: "upi",
      })
    ).toMatchObject({ allowed: true, refundPct: 0, refundInr: 0, tier: "LATE_FORFEIT" });

    expect(
      calculateCancellationRefund({
        startsAt: new Date("2026-12-01T09:30:00.000Z"), // already kicked off
        now,
        totalPaidInr: 400,
        payMethod: "upi",
      }).allowed
    ).toBe(false);
  });

  it("formats IST dates accurately across midnight boundaries", () => {
    // 2026-11-30T15:00:00Z = 8:30 PM IST on Nov 30
    const labels = formatIstMatchLabels(
      "2026-11-30T15:00:00.000Z",
      new Date("2026-11-30T05:30:00.000Z") // 11:00 AM IST Nov 30
    );
    expect(labels.dateLabel).toBe("Tonight");
    expect(labels.dayGroup).toBe("Tonight");
    expect(labels.timeLabel).toContain("8:30");
  });
});

describe("Cryptography, QR Signing, Razorpay HMAC & Penalty Nonce", () => {
  it("generates unique ticket codes and verifies QR HMAC", () => {
    const code = generateTicketCode();
    expect(code).toMatch(/^WF-[A-Z2-9]{4}-\d{4}$/);
    const gameId = "11111111-1111-4111-8111-111111111111";
    const sig = signQrPayload(code, gameId, "unit-test-secret");
    expect(verifyQrPayload(code, gameId, sig, "unit-test-secret")).toBe(true);
    expect(verifyQrPayload(code, "other-game", sig, "unit-test-secret")).toBe(false);
  });

  it("verifies Razorpay payment & webhook signatures timing-safely", () => {
    const secret = "rzp_test_secret_123";
    const sig = createHmac("sha256", secret).update("order_abc|pay_xyz").digest("hex");
    expect(
      verifyRazorpayPaymentSignature({
        orderId: "order_abc",
        paymentId: "pay_xyz",
        signature: sig,
        secret,
      })
    ).toBe(true);
    expect(
      verifyRazorpayPaymentSignature({
        orderId: "order_abc",
        paymentId: "pay_tampered",
        signature: sig,
        secret,
      })
    ).toBe(false);

    const rawBody = JSON.stringify({ event: "payment.captured" });
    const whSig = createHmac("sha256", "whsec_123").update(rawBody).digest("hex");
    expect(
      verifyRazorpayWebhookSignature({ rawBody, signature: whSig, webhookSecret: "whsec_123" })
    ).toBe(true);
  });

  it("blocks impossible instant penalty shootout claims and passes realistic human rounds", () => {
    const issued = 1_700_000_000_000;
    const token = signPenaltySession("nonce123", issued, "pen-sec");
    // Too fast (400ms after issuing)
    expect(verifyPenaltySession(token, issued + 400, 1800, 600_000, "pen-sec").valid).toBe(false);
    // Realistic human round (5s later)
    expect(verifyPenaltySession(token, issued + 5000, 1800, 600_000, "pen-sec").valid).toBe(true);
    // Tampered token
    expect(verifyPenaltySession(`${token}x`, issued + 5000, 1800, 600_000, "pen-sec").valid).toBe(false);
  });
});

describe("Dynamic RFC-5545 Calendar Generator", () => {
  it("generates accurate UTC DTSTART/DTEND and venue pin without hardcoded dates", () => {
    const ics = buildMatchIcs({
      ticketCode: "WF-ABCD-1234",
      gameTitle: "Friday Floodlight 7v7",
      format: "7v7",
      venue: "Saket Sports Complex · Turf A",
      position: "MID",
      spots: 2,
      startsAtIso: "2026-12-05T15:00:00.000Z",
      durationMins: 90,
      lat: 28.5245,
      lng: 77.2066,
    });
    expect(ics).toContain("DTSTART:20261205T150000Z");
    expect(ics).toContain("DTEND:20261205T163000Z");
    expect(ics).toContain("URL;VALUE=URI:https://maps.google.com/?q=28.5245,77.2066");
    expect(ics).not.toContain("20261128T150000Z");
  });
});
