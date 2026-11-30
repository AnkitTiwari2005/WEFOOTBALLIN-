import { parsePhoneNumberFromString } from "libphonenumber-js";
import { z } from "zod";

export const PositionSchema = z.enum(["GK", "DEF", "MID", "FWD"]);
export const MatchFormatSchema = z.enum(["5v5", "6v6", "7v7", "9v9"]);
export const CityZoneSchema = z.enum(["South Delhi", "Gurgaon", "Noida", "West Delhi"]);
export const PayMethodSchema = z.enum(["upi", "card", "turf"]);

/**
 * Normalizes Indian / international phone input into strict E.164 format (+91XXXXXXXXXX).
 * Rejects short or impossible numbers cleanly with a user-readable message.
 */
export function normalizePhoneE164(raw: string): string {
  const cleaned = raw.trim();
  const parsed = parsePhoneNumberFromString(cleaned, "IN");
  if (!parsed || !parsed.isValid()) {
    throw new Error("Enter a valid 10-digit Indian WhatsApp number (e.g. +91 98XXX XXXXX).");
  }
  if (parsed.country === "IN" && !/^\+91[6-9]\d{9}$/.test(parsed.number)) {
    throw new Error("Indian mobile numbers must start with 6, 7, 8, or 9.");
  }
  return parsed.number;
}

export const IndianPhoneSchema = z
  .string()
  .trim()
  .min(8, "Enter a valid WhatsApp number.")
  .max(20, "Phone number is too long.")
  .transform((val, ctx) => {
    try {
      return normalizePhoneE164(val);
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : "Invalid phone number.",
      });
      return z.NEVER;
    }
  });

export const GstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, "Enter a valid 15-character GSTIN.")
  .optional()
  .or(z.literal("").transform(() => undefined));

export const BookingHoldInputSchema = z.object({
  idempotencyKey: z.string().uuid("Invalid request idempotency key."),
  gameId: z.string().uuid("Invalid match ID."),
  contactName: z.string().trim().min(2, "Enter your full name.").max(60, "Name is too long."),
  contactPhone: IndianPhoneSchema,
  primaryPos: PositionSchema,
  spots: z.number().int().min(1).max(3),
  payMethod: PayMethodSchema,
  promoCode: z.string().trim().max(32).optional(),
  useWallet: z.boolean().optional().default(false),
  slots: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(40).optional(),
        position: PositionSchema.optional(),
      })
    )
    .max(3)
    .optional(),
  turnstileToken: z.string().optional(),
});

export const BookingVerifyInputSchema = z.object({
  razorpayOrderId: z.string().min(5),
  razorpayPaymentId: z.string().min(5),
  razorpaySignature: z.string().min(10),
});

export const WaitlistInputSchema = z.object({
  gameId: z.string().uuid("Invalid match ID."),
  playerName: z.string().trim().min(2).max(60),
  phone: IndianPhoneSchema,
  preferredPos: PositionSchema.default("MID"),
  spotsRequested: z.number().int().min(1).max(3).default(1),
  turnstileToken: z.string().optional(),
});

export const HostInquiryInputSchema = z.object({
  captainName: z.string().trim().max(60).optional(),
  captainPhone: IndianPhoneSchema,
  zone: CityZoneSchema,
  format: MatchFormatSchema,
  durationMins: z.union([z.literal(60), z.literal(90), z.literal(120)]),
  addons: z.object({
    film: z.boolean(),
    ref: z.boolean(),
    drinks: z.boolean(),
  }),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  preferredTimeWindow: z.string().trim().max(40).optional(),
  needCommunityFill: z.boolean().optional().default(false),
  turnstileToken: z.string().optional(),
});

export const TournamentRegisterInputSchema = z.object({
  entryType: z.enum(["SQUAD", "FREE_AGENT"]).default("SQUAD"),
  teamName: z.string().trim().min(2, "Enter squad or player name.").max(70),
  captainPhone: IndianPhoneSchema,
  captainEmail: z.string().trim().email().optional().or(z.literal("").transform(() => undefined)),
  companyName: z.string().trim().max(80).optional(),
  gstin: GstinSchema,
  preferredPos: PositionSchema.optional(),
  turnstileToken: z.string().optional(),
});

export const PenaltyClaimInputSchema = z.object({
  sessionToken: z.string().min(10),
  roundGoals: z.number().int().min(0).max(5),
  streak: z.number().int().min(0).max(50),
  turnstileToken: z.string().optional(),
});
