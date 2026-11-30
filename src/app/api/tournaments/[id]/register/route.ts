import { NextResponse } from "next/server";
import { getEnv, isSupabaseConfigured } from "@/lib/env";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { TournamentRegisterInputSchema } from "@/lib/validators/common";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("tournaments.register", async (req, { requestId, params }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("inquiry", ip);

  const tournamentKey = params?.id?.trim();
  if (!tournamentKey) {
    throw new AppError("ERR_VALIDATION", "Tournament identifier required.", 400);
  }

  const raw = await req.json().catch(() => null);
  const input = TournamentRegisterInputSchema.parse(raw);
  await verifyTurnstileToken(input.turnstileToken, ip);

  if (!isSupabaseConfigured()) {
    throw new AppError("ERR_SERVICE_UNCONFIGURED", "Database is not connected yet.", 503);
  }

  const db = getSupabaseAdmin();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tournamentKey);
  const { data: tourney } = await db
    .from("tournaments")
    .select("id, name, allow_solo_draft, gst_invoice_available")
    .eq(isUuid ? "id" : "slug", tournamentKey)
    .maybeSingle();

  if (!tourney) {
    throw new AppError("ERR_NOT_FOUND", "Tournament not found.", 404);
  }
  if (input.entryType === "FREE_AGENT" && !tourney.allow_solo_draft) {
    throw new AppError("ERR_CONFLICT", `${tourney.name} accepts full squad entries only.`, 409);
  }

  const { data: created, error } = await db
    .from("tournament_entries")
    .insert({
      tournament_id: tourney.id,
      entry_type: input.entryType,
      team_name: input.teamName,
      captain_phone_e164: input.captainPhone,
      captain_email: input.captainEmail ?? null,
      company_name: input.companyName ?? null,
      gstin: tourney.gst_invoice_available ? input.gstin ?? null : null,
      preferred_pos: input.preferredPos ?? null,
    })
    .select("id")
    .single();

  if (error || !created) {
    throw new AppError("ERR_INTERNAL", "Could not register entry. Please retry.", 500, { retryable: true });
  }

  await enqueueWhatsAppNotification({
    toE164: input.captainPhone,
    eventType: "TOURNAMENT_ENTRY_CAPTAIN",
    dedupeKey: `t_cap:${created.id}`,
    fallbackEmail: input.captainEmail,
    text: `WEFOOTBALLIN' received your ${input.entryType === "FREE_AGENT" ? "Free Agent" : "Squad"} registration (${input.teamName}) for ${tourney.name}. Commissioner will confirm fixtures & slot payment on WhatsApp.`,
  });

  const opsPhone = getEnv().OPS_ALERT_WHATSAPP;
  if (opsPhone) {
    await enqueueWhatsAppNotification({
      toE164: opsPhone,
      eventType: "TOURNAMENT_ENTRY_OPS",
      dedupeKey: `t_ops:${created.id}`,
      text: `NEW TOURNAMENT ENTRY (${tourney.name}): ${input.teamName} (${input.entryType}) · Phone: ${input.captainPhone}`,
    });
  }

  return NextResponse.json({ ok: true, requestId, entryId: created.id }, { status: 201 });
});
