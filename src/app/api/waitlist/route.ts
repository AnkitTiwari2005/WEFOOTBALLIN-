import { NextResponse } from "next/server";
import { dbQueryOne } from "@/lib/db";
import { getSessionUser } from "@/lib/server/auth";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";
import { enforceRateLimit, getClientIp } from "@/lib/server/ratelimit";
import { verifyTurnstileToken } from "@/lib/server/turnstile";
import { WaitlistInputSchema } from "@/lib/validators/common";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("waitlist.join", async (req, { requestId }) => {
  const ip = getClientIp(req);
  await enforceRateLimit("waitlist", ip);

  const raw = await req.json().catch(() => null);
  const input = WaitlistInputSchema.parse(raw);
  await verifyTurnstileToken(input.turnstileToken, ip);

  const game = await dbQueryOne<{ id: string; title: string; status: string }>(
    `select id, title, status from public.games where id = $1`,
    [input.gameId]
  );
  if (!game) throw new AppError("ERR_NOT_FOUND", "Match not found.", 404);
  if (game.status !== "SCHEDULED") throw new AppError("ERR_CONFLICT", "Waitlist is closed for this match.", 409);

  const user = await getSessionUser();

  let entry: { id: string } | null = null;
  try {
    entry = await dbQueryOne<{ id: string }>(
      `insert into public.waitlist_entries (game_id, user_id, player_name, phone_e164, preferred_pos, spots_requested)
       values ($1, $2, $3, $4, $5::pitch_pos, $6)
       returning id`,
      [input.gameId, user?.id ?? null, input.playerName, input.phone, input.preferredPos, input.spotsRequested]
    );
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e.code === "23505") {
      throw new AppError("ERR_CONFLICT", "You are already on the priority waitlist for this match.", 409);
    }
    throw mapPostgresError(e);
  }

  await enqueueWhatsAppNotification({
    toE164: input.phone,
    eventType: "WAITLIST_JOINED",
    dedupeKey: `wl_join:${entry!.id}`,
    text: `You're on the priority waitlist for ${game.title}. We'll ping you here with a 20-min claim link the second a spot opens!`,
  });

  return NextResponse.json({ ok: true, requestId, waitlistId: entry!.id }, { status: 201 });
});
