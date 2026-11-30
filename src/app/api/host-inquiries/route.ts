import { NextResponse } from "next/server";
import { getEnv, isSupabaseConfigured } from "@/lib/env";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { calculateHostInquiryQuote } from "@/lib/server/pricing";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseServer } from "@/lib/supabase/server";
import { HostInquiryInputSchema } from "@/lib/validators/common";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("hostInquiries.create", async (req, { requestId }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("inquiry", ip);

  const raw = await req.json().catch(() => null);
  const input = HostInquiryInputSchema.parse(raw);
  await verifyTurnstileToken(input.turnstileToken, ip);

  // Authoritative server-side pricing calculation (never trust client price)
  const quote = calculateHostInquiryQuote({
    format: input.format,
    durationMins: input.durationMins,
    addons: input.addons,
  });

  if (!isSupabaseConfigured()) {
    throw new AppError("ERR_SERVICE_UNCONFIGURED", "Database is not connected yet.", 503);
  }

  const db = getSupabaseAdmin();
  const ssr = getSupabaseServer();
  const authRes = ssr ? await ssr.auth.getUser() : { data: { user: null } };

  const { data: created, error } = await db
    .from("host_inquiries")
    .insert({
      user_id: authRes.data.user?.id ?? null,
      captain_name: input.captainName ?? null,
      captain_phone_e164: input.captainPhone,
      zone: input.zone,
      format: input.format,
      duration_mins: input.durationMins,
      addons: input.addons,
      preferred_date: input.preferredDate ?? null,
      preferred_time_window: input.preferredTimeWindow ?? null,
      need_community_fill: input.needCommunityFill,
      estimated_total_inr: quote.totalInr,
      estimated_per_player_inr: quote.perPlayerInr,
    })
    .select("id")
    .single();

  if (error || !created) {
    throw new AppError("ERR_INTERNAL", "Could not save turf inquiry. Please retry.", 500, { retryable: true });
  }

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

  return NextResponse.json(
    {
      ok: true,
      requestId,
      inquiryId: created.id,
      quote,
    },
    { status: 201 }
  );
});
