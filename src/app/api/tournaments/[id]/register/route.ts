import { NextResponse } from "next/server";
import { dbQueryOne } from "@/lib/db";
import { getEnv, isDatabaseConfigured } from "@/lib/env";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { TournamentRegisterInputSchema } from "@/lib/validators/common";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("tournaments.register", async (req, { requestId, params }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("inquiry", ip);

  const tournamentKey = params?.id?.trim();
  if (!tournamentKey) throw new AppError("ERR_VALIDATION", "Tournament identifier required.", 400);

  const raw = await req.json().catch(() => null);
  const input = TournamentRegisterInputSchema.parse(raw);
  await verifyTurnstileToken(input.turnstileToken, ip);

  if (!isDatabaseConfigured()) throw new AppError("ERR_SERVICE_UNCONFIGURED", "Database is not connected.", 503);

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tournamentKey);
  const tourney = await dbQueryOne<{
    id: string;
    name: string;
    allow_solo_draft: boolean;
    gst_invoice_available: boolean;
  }>(
    `select id, name, allow_solo_draft, gst_invoice_available
       from public.tournaments
      where ${isUuid ? "id = $1::uuid" : "slug = $1"}`,
    [tournamentKey]
  );

  if (!tourney) throw new AppError("ERR_NOT_FOUND", "Tournament not found.", 404);
  if (input.entryType === "FREE_AGENT" && !tourney.allow_solo_draft) {
    throw new AppError("ERR_CONFLICT", `${tourney.name} accepts full squad entries only.`, 409);
  }

  const created = await dbQueryOne<{ id: string }>(
    `insert into public.tournament_entries (
       tournament_id, entry_type, team_name, captain_phone_e164,
       captain_email, company_name, gstin, preferred_pos
     ) values ($1, $2, $3, $4, $5, $6, $7, $8::pitch_pos)
     returning id`,
    [
      tourney.id,
      input.entryType,
      input.teamName,
      input.captainPhone,
      input.captainEmail ?? null,
      input.companyName ?? null,
      tourney.gst_invoice_available ? input.gstin ?? null : null,
      input.preferredPos ?? null,
    ]
  );

  if (!created) throw new AppError("ERR_INTERNAL", "Could not register entry.", 500, { retryable: true });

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
