import { NextResponse } from "next/server";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseServer } from "@/lib/supabase/server";
import { WaitlistInputSchema } from "@/lib/validators/common";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("waitlist.join", async (req, { requestId }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("waitlist", ip);

  const raw = await req.json().catch(() => null);
  const input = WaitlistInputSchema.parse(raw);
  await verifyTurnstileToken(input.turnstileToken, ip);

  const db = getSupabaseAdmin();
  const ssr = getSupabaseServer();
  const authRes = ssr ? await ssr.auth.getUser() : { data: { user: null } };

  const { data: game } = await db
    .from("games")
    .select("id, title, status")
    .eq("id", input.gameId)
    .maybeSingle();

  if (!game) {
    throw new AppError("ERR_NOT_FOUND", "Match not found.", 404);
  }
  if (game.status !== "SCHEDULED") {
    throw new AppError("ERR_CONFLICT", "Waitlist is closed for this match.", 409);
  }

  const { data: entry, error } = await db
    .from("waitlist_entries")
    .insert({
      game_id: input.gameId,
      user_id: authRes.data.user?.id ?? null,
      player_name: input.playerName,
      phone_e164: input.phone,
      preferred_pos: input.preferredPos,
      spots_requested: input.spotsRequested,
    })
    .select("id, created_at")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new AppError("ERR_CONFLICT", "You are already on the priority waitlist for this match.", 409);
    }
    throw new AppError("ERR_INTERNAL", "Could not join waitlist. Please retry.", 500, { retryable: true });
  }

  await enqueueWhatsAppNotification({
    toE164: input.phone,
    eventType: "WAITLIST_JOINED",
    dedupeKey: `wl_join:${entry.id}`,
    text: `You're on the priority waitlist for ${game.title}. We'll ping you here with a 20-min claim link the second a spot opens!`,
  });

  return NextResponse.json({ ok: true, requestId, waitlistId: entry.id }, { status: 201 });
});
