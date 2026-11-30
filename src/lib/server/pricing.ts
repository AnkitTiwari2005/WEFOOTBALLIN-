export type MatchFormat = "5v5" | "6v6" | "7v7" | "9v9";

export interface PromoRule {
  discountType: "FLAT_INR" | "PERCENT";
  value: number;
  minOrderInr?: number;
  maxDiscountInr?: number | null;
}

export const DEFAULT_HOST_PRICING = {
  formats: {
    "5v5": { players: 10, basePerHr: 2800 },
    "6v6": { players: 12, basePerHr: 3200 },
    "7v7": { players: 14, basePerHr: 3900 },
    "9v9": { players: 18, basePerHr: 5200 },
  },
  addons: { film: 600, ref: 500, drinks: 350 },
} as const;

export function calculateMatchCheckoutQuote(input: {
  unitPriceInr: number;
  spots: number;
  promo?: PromoRule | null;
  walletBalanceInr?: number;
  useWallet?: boolean;
}) {
  const subtotalInr = Math.max(0, Math.round(input.unitPriceInr) * input.spots);
  let discountInr = 0;

  if (input.promo && subtotalInr >= (input.promo.minOrderInr ?? 0)) {
    if (input.promo.discountType === "FLAT_INR") {
      discountInr = input.promo.value;
    } else {
      discountInr = Math.round((subtotalInr * input.promo.value) / 100);
      if (input.promo.maxDiscountInr != null) {
        discountInr = Math.min(discountInr, input.promo.maxDiscountInr);
      }
    }
    discountInr = Math.min(discountInr, subtotalInr);
  }

  const afterPromo = Math.max(0, subtotalInr - discountInr);
  const walletUsedInr =
    input.useWallet && (input.walletBalanceInr ?? 0) > 0
      ? Math.min(input.walletBalanceInr!, afterPromo)
      : 0;

  const totalInr = Math.max(0, afterPromo - walletUsedInr);
  return { subtotalInr, discountInr, walletUsedInr, totalInr };
}

export function calculateHostInquiryQuote(input: {
  format: MatchFormat;
  durationMins: 60 | 90 | 120;
  addons: { film: boolean; ref: boolean; drinks: boolean };
}) {
  const meta = DEFAULT_HOST_PRICING.formats[input.format];
  const turf = Math.round(meta.basePerHr * (input.durationMins / 60));
  const extras =
    (input.addons.film ? DEFAULT_HOST_PRICING.addons.film : 0) +
    (input.addons.ref ? DEFAULT_HOST_PRICING.addons.ref : 0) +
    (input.addons.drinks ? DEFAULT_HOST_PRICING.addons.drinks : 0);
  const totalInr = turf + extras;
  const perPlayerInr = Math.round(totalInr / meta.players);
  return { totalInr, perPlayerInr, players: meta.players };
}

export function calculateCancellationRefund(input: {
  startsAt: Date;
  now?: Date;
  totalPaidInr: number;
  payMethod: "upi" | "card" | "turf" | "credit";
  fullRefundHours?: number;
  partialRefundHours?: number;
  partialRefundPct?: number;
}) {
  const now = input.now ?? new Date();
  const hoursBefore = (input.startsAt.getTime() - now.getTime()) / (1000 * 60 * 60);
  const fullH = input.fullRefundHours ?? 6;
  const partH = input.partialRefundHours ?? 2;
  const partPct = input.partialRefundPct ?? 50;

  if (hoursBefore <= 0) {
    return { allowed: false, refundPct: 0, refundInr: 0, tier: "STARTED" as const };
  }
  if (input.payMethod === "turf" || input.totalPaidInr === 0) {
    return { allowed: true, refundPct: 0, refundInr: 0, tier: "NO_CHARGE" as const };
  }
  if (hoursBefore >= fullH) {
    return { allowed: true, refundPct: 100, refundInr: input.totalPaidInr, tier: "FULL" as const };
  }
  if (hoursBefore >= partH) {
    return {
      allowed: true,
      refundPct: partPct,
      refundInr: Math.round((input.totalPaidInr * partPct) / 100),
      tier: "PARTIAL" as const,
    };
  }
  return { allowed: true, refundPct: 0, refundInr: 0, tier: "LATE_FORFEIT" as const };
}

const IST_DAY_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const IST_TIME_FMT = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const IST_WEEKDAY_FMT = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "long",
});

const IST_SHORT_DATE_FMT = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  day: "numeric",
  month: "short",
});

export function formatIstMatchLabels(startsAtIso: string, referenceNow = new Date()) {
  const kickoff = new Date(startsAtIso);
  const todayIst = IST_DAY_FMT.format(referenceNow);
  const tomorrowDate = new Date(referenceNow.getTime() + 24 * 60 * 60 * 1000);
  const tomorrowIst = IST_DAY_FMT.format(tomorrowDate);
  const kickoffIst = IST_DAY_FMT.format(kickoff);

  const timeLabel = IST_TIME_FMT.format(kickoff).toUpperCase();
  const weekday = IST_WEEKDAY_FMT.format(kickoff);

  let dateLabel: string;
  let dayGroup: "Tonight" | "Tomorrow" | "This Weekend";

  if (kickoffIst === todayIst) {
    dateLabel = "Tonight";
    dayGroup = "Tonight";
  } else if (kickoffIst === tomorrowIst) {
    dateLabel = "Tomorrow";
    dayGroup = "Tomorrow";
  } else if (weekday === "Saturday" || weekday === "Sunday") {
    dateLabel = weekday;
    dayGroup = "This Weekend";
  } else {
    dateLabel = IST_SHORT_DATE_FMT.format(kickoff);
    dayGroup = "This Weekend";
  }

  return { dateLabel, timeLabel, dayGroup };
}
