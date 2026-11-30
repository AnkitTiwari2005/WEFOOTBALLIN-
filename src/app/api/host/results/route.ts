import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseServer } from "@/lib/supabase/server";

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
  const ssr = getSupabaseServer();
  const authRes = ssr ? await ssr.auth.getUser() : { data: { user: null } };
  const user = authRes.data.user;
  if (!user) {
    throw new AppError("ERR_UNAUTHORIZED", "Host sign-in required.", 401);
  }

  const raw = await req.json().catch(() => null);
  const input = MatchResultsSchema.parse(raw);
  const db = getSupabaseAdmin();

  const [{ data: profile }, { data: game }] = await Promise.all([
    db.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    db.from("games").select("id, host_id, status").eq("id", input.gameId).maybeSingle(),
  ]);

  if (!game) {
    throw new AppError("ERR_NOT_FOUND", "Match not found.", 404);
  }
  const isAdmin = profile?.role === "ops_admin";
  const isAssignedHost = profile?.role === "host" && game.host_id === user.id;
  if (!isAdmin && !isAssignedHost) {
    throw new AppError("ERR_FORBIDDEN", "Only the assigned match host or ops admin can submit results.", 403);
  }

  if (input.playerStats.length > 0) {
    await db.from("match_player_stats").insert(
      input.playerStats.map((s) => ({
        game_id: input.gameId,
        player_id: s.playerId,
        goals: s.goals,
        clean_sheet: s.cleanSheet,
        rating: s.rating ?? null,
        is_mvp: s.isMvp,
      }))
    );
  }

  if (input.markNoShowBookingIds.length > 0) {
    const { data: noShowBookings } = await db
      .from("bookings")
      .update({ status: "NO_SHOW" })
      .in("id", input.markNoShowBookingIds)
      .eq("game_id", input.gameId)
      .in("status", ["CONFIRMED", "RESERVED_TURF"])
      .select("user_id");

    for (const row of noShowBookings ?? []) {
      if (row.user_id) {
        const { data: prof } = await db
          .from("profiles")
          .select("no_show_strikes")
          .eq("id", row.user_id)
          .maybeSingle();
        await db
          .from("profiles")
          .update({ no_show_strikes: (prof?.no_show_strikes ?? 0) + 1 })
          .eq("id", row.user_id);
      }
    }
  }

  await db.from("games").update({ status: "COMPLETED", updated_at: new Date().toISOString() }).eq("id", input.gameId);

  return NextResponse.json({ ok: true, requestId, completedGameId: input.gameId });
});
