import { NextResponse } from "next/server";
import { dbQueryOne } from "@/lib/db";
import { getEnv, isDatabaseConfigured } from "@/lib/env";
import { getSessionUser } from "@/lib/server/auth";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { calculateHostInquiryQuote } from "@/lib/server/pricing";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { HostInquiryInputSchema } from "@/lib/validators/common";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("hostInquiries.create", async (req, { requestId }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("inquiry", ip);

  const raw = await req.json().catch(() => null);
  const input = HostInquiryInputSchema.parse(raw);
  await verifyTurnstileToken(input.turnstileToken, ip);

  const quote = calculateHostInquiryQuote({
    format: input.format,
    durationMins: input.durationMins,
    addons: input.addons,
  });

  if (!isDatabaseConfigured()) {
    throw new AppError("ERR_SERVICE_UNCONFIGURED", "Database is not connected.", 503);
  }

  const user = await getSessionUser();
  const created = await dbQueryOne<{ id: string }>(
    `insert into public.host_inquiries (
       user_id, captain_name, captain_phone_e164, zone, format, duration_mins,
       addons, preferred_date, preferred_time_window, need_community_fill,
       estimated_total_inr, estimated_per_player_inr
     ) values ($1, $2, $3, $4, $5::match_format, $6, $7::jsonb, $8::date, $9, $10, $11, $12)
     returning id`,
    [
      user?.id ?? null,
      input.captainName ?? null,
      input.captainPhone,
      input.zone,
      input.format,
      input.durationMins,
      JSON.stringify(input.addons),
      input.preferredDate ?? null,
      input.preferredTimeWindow ?? null,
      input.needCommunityFill,
      quote.totalInr,
      quote.perPlayerInr,
    ]
  );

  if (!created) throw new AppError("ERR_INTERNAL", "Could not save turf inquiry.", 500, { retryable: true });

  await enqueueWhatsAppNotification({
    toE164: input.captainPhone,
    eventType: "HOST_INQUIRY_CAPTAIN",
    dedupeKey: `host_cap:${created.id}`,
    text: `WEFOOTBALLIN' received your ${input.format} (${input.durationMins}m) request in ${input.zone} (~₹${quote.perPlayerInr}/player). Our ops lead will share 3 open floodlit slots shortly!`,
  });

  const opsPhone = getEnv().OPS_ALERT_WHATSAPP;
  if (opsPhone) {
    await enqueueWhatsAppNotification({
      toE164: opsPhone,
      eventType: "HOST_INQUIRY_OPS",
      dedupeKey: `host_ops:${created.id}`,
      text: `NEW TURF LEAD: ${input.format} ${input.durationMins}m in ${input.zone} | Total ₹${quote.totalInr} | Captain: ${input.captainPhone}`,
    });
  }

  return NextResponse.json({ ok: true, requestId, inquiryId: created.id, quote }, { status: 201 });
});
