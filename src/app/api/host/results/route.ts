import { NextResponse } from "next/server";
import { z } from "zod";
import { dbQueryOne, withDbTransaction } from "@/lib/db";
import { getSessionUser } from "@/lib/server/auth";
import { AppError, withApiHandler } from "@/lib/server/errors";

const MatchResultsSchema = z.object({
  gameId: z.string().uuid(),
  playerStats: z
    .array(
      z.object({
        playerId: z.string().uuid(),
        goals: z.number().int().min(0).max(20).default(0),
        cleanSheet: z.boolean().default(false),
        rating: z.number().min(1).max(10).optional(),
        isMvp: z.boolean().default(false),
      })
    )
    .max(30),
  markNoShowBookingIds: z.array(z.string().uuid()).max(26).optional().default([]),
});

export const POST = withApiHandler("host.results", async (req, { requestId }) => {
  const user = await getSessionUser();
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Host sign-in required.", 401);

  const raw = await req.json().catch(() => null);
  const input = MatchResultsSchema.parse(raw);

  const game = await dbQueryOne<{ id: string; host_id: string | null }>(
    `select id, host_id from public.games where id = $1`,
    [input.gameId]
  );
  if (!game) throw new AppError("ERR_NOT_FOUND", "Match not found.", 404);

  const isAssignedHost = user.role === "host" && game.host_id === user.id;
  if (user.role !== "ops_admin" && !isAssignedHost) {
    throw new AppError("ERR_FORBIDDEN", "Only the assigned match host or ops admin can submit results.", 403);
  }

  await withDbTransaction(async (client) => {
    for (const s of input.playerStats) {
      await client.query(
        `insert into public.match_player_stats (game_id, player_id, goals, clean_sheet, rating, is_mvp)
         values ($1, $2, $3, $4, $5, $6)`,
        [input.gameId, s.playerId, s.goals, s.cleanSheet, s.rating ?? null, s.isMvp]
      );
    }

    if (input.markNoShowBookingIds.length > 0) {
      const noShows = await client.query<{ user_id: string | null }>(
        `update public.bookings
            set status = 'NO_SHOW'
          where id = any($1::uuid[])
            and game_id = $2
            and status in ('CONFIRMED', 'RESERVED_TURF')
         returning user_id`,
        [input.markNoShowBookingIds, input.gameId]
      );
      for (const row of noShows.rows) {
        if (row.user_id) {
          await client.query(`update public.profiles set no_show_strikes = no_show_strikes + 1 where id = $1`, [
            row.user_id,
          ]);
        }
      }
    }

    await client.query(`update public.games set status = 'COMPLETED', updated_at = now() where id = $1`, [
      input.gameId,
    ]);
  });

  return NextResponse.json({ ok: true, requestId, completedGameId: input.gameId });
});
