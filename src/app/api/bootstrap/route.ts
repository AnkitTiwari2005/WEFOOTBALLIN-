import { NextResponse } from "next/server";
import { COMMUNITY_VOICES, GAMES, LEADERBOARD, TOURNAMENTS } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/env";
import { withApiHandler } from "@/lib/server/errors";
import { formatIstMatchLabels } from "@/lib/server/pricing";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const GET = withApiHandler("bootstrap", async (_req, { requestId }) => {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      ok: true,
      requestId,
      mode: "demo",
      games: GAMES,
      tournaments: TOURNAMENTS,
      leaderboard: LEADERBOARD,
      communityVoices: COMMUNITY_VOICES,
      settings: {
        pitchWeather: { state: "dry", label: "All Pitches Dry", alertBanner: null },
        season: { name: "Season 04", label: "SEASON 04 LIVE · DELHI NCR" },
        weather: { tempC: 21, condition: "CLEAR NIGHT", surfaceLabel: "FIFA PRO TURF" },
        totals: { gamesPerMonth: "120+", verifiedPlayers: "2,400+", floodlitTurfs: 18, avgRating: "4.9" },
      },
      user: null,
      passes: [],
      walletBalanceInr: 0,
    });
  }

  const db = getSupabaseAdmin();
  const ssr = getSupabaseServer();
  const authRes = ssr ? await ssr.auth.getUser() : { data: { user: null } };
  const user = authRes.data.user;

  const [gamesRes, rosterRes, tourneysRes, teamsRes, lbRes, voicesRes, settingsRes] = await Promise.all([
    db
      .from("games")
      .select("*, venues(*)")
      .eq("is_private", false)
      .gte("starts_at", new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString())
      .order("starts_at", { ascending: true }),
    db.from("v_public_game_roster").select("*"),
    db.from("tournaments").select("*").order("sort_order", { ascending: true }),
    db.from("tournament_teams").select("*").order("pts", { ascending: false }).order("sort_pos", { ascending: true }),
    db.from("v_season_leaderboard").select("*").limit(12),
    db.from("testimonials").select("*").eq("is_featured", true).order("sort_order", { ascending: true }),
    db.from("platform_settings").select("*"),
  ]);

  const rosterByGame = new Map<string, Array<{ name: string; initials: string; pos: string; team: string; matches: number }>>();
  (rosterRes.data ?? []).forEach((r) => {
    const list = rosterByGame.get(r.game_id) ?? [];
    list.push({ name: r.name, initials: r.initials, pos: r.pos, team: r.team, matches: r.matches });
    rosterByGame.set(r.game_id, list);
  });

  const games = (gamesRes.data ?? []).map((g) => {
    const labels = formatIstMatchLabels(g.starts_at);
    const venue = g.venues as {
      name: string;
      neighborhood: string;
      zone: string;
      surface: string;
      lat: number;
      lng: number;
    };
    return {
      id: g.id,
      slug: g.slug,
      title: g.title,
      venue: venue?.name ?? "Delhi NCR Turf",
      neighborhood: venue?.neighborhood ?? "",
      zone: venue?.zone ?? "South Delhi",
      startsAtIso: g.starts_at,
      dayGroup: labels.dayGroup,
      dateLabel: labels.dateLabel,
      timeLabel: labels.timeLabel,
      durationMins: g.duration_mins,
      format: g.format,
      skill: g.skill,
      price: g.price_inr,
      capacity: g.capacity,
      filled: g.reserved_count,
      status: g.status,
      allowPayAtTurf: g.allow_pay_at_turf,
      hostName: g.host_display_name,
      hostTag: g.host_tag,
      surface: venue?.surface ?? "FIFA Pro Turf",
      amenities: g.amenities ?? [],
      featured: g.is_featured,
      lat: venue?.lat,
      lng: venue?.lng,
      coordinates: venue ? `${venue.lat.toFixed(4)}° N, ${venue.lng.toFixed(4)}° E` : "",
      vibeNote: g.vibe_note,
      roster: rosterByGame.get(g.id) ?? [],
    };
  });

  const teamsByTourney = new Map<string, Array<{ pos: number; team: string; p: number; gd: string; pts: number }>>();
  (teamsRes.data ?? []).forEach((t, idx) => {
    const arr = teamsByTourney.get(t.tournament_id) ?? [];
    const gdNum = (t.gf ?? 0) - (t.ga ?? 0);
    arr.push({
      pos: arr.length + 1 || idx + 1,
      team: t.name,
      p: t.played,
      gd: gdNum > 0 ? `+${gdNum}` : `${gdNum}`,
      pts: t.pts,
    });
    teamsByTourney.set(t.tournament_id, arr);
  });

  const tournaments = (tourneysRes.data ?? []).map((t) => ({
    id: t.id,
    slug: t.slug,
    name: t.name,
    season: t.season,
    tagline: t.tagline,
    zone: t.zone,
    venue: t.venue_name,
    format: t.format_label,
    teamsCount: t.teams_count,
    entryFeeInr: t.entry_fee_inr,
    prizePool: t.prize_pool_label,
    status: t.status,
    dates: t.date_range_label,
    allowSoloDraft: t.allow_solo_draft,
    gstInvoiceAvailable: t.gst_invoice_available,
    highlightStat: { label: t.highlight_label, value: t.highlight_value },
    topScorer: { name: t.top_scorer_name, team: t.top_scorer_team, goals: t.top_scorer_goals },
    standings: teamsByTourney.get(t.id) ?? [],
    perks: t.perks ?? [],
  }));

  const settingsMap = Object.fromEntries((settingsRes.data ?? []).map((s) => [s.key, s.value]));

  let userPasses: unknown[] = [];
  let walletBalanceInr = 0;
  let userProfile: unknown = null;

  if (user) {
    const [profileRes, passesRes, walletRes] = await Promise.all([
      db.from("profiles").select("id, full_name, role, phone_verified, best_penalty_streak").eq("id", user.id).maybeSingle(),
      db
        .from("bookings")
        .select("*, games(title, format, starts_at, duration_mins, venues(name, lat, lng)), booking_slots(team, position)")
        .eq("user_id", user.id)
        .in("status", ["CONFIRMED", "RESERVED_TURF", "CHECKED_IN", "REFUND_PENDING"])
        .order("created_at", { ascending: false }),
      db.from("v_user_wallet_balance").select("balance_inr").eq("user_id", user.id).maybeSingle(),
    ]);

    userProfile = profileRes.data;
    walletBalanceInr = walletRes.data?.balance_inr ?? 0;
    userPasses = passesRes.data ?? [];
  }

  return NextResponse.json({
    ok: true,
    requestId,
    mode: "supabase",
    games,
    tournaments,
    leaderboard: (lbRes.data ?? []).length > 0 ? lbRes.data : LEADERBOARD,
    communityVoices: (voicesRes.data ?? []).length > 0 ? voicesRes.data : COMMUNITY_VOICES,
    settings: {
      pitchWeather: settingsMap.pitch_weather_status ?? { state: "dry", label: "All Pitches Dry", alertBanner: null },
      season: settingsMap.active_season ?? { name: "Season 04", label: "SEASON 04 LIVE · DELHI NCR" },
      weather: settingsMap.weather_telemetry ?? { tempC: 21, condition: "CLEAR NIGHT", surfaceLabel: "FIFA PRO TURF" },
      totals: settingsMap.legacy_totals ?? { gamesPerMonth: "120+", verifiedPlayers: "2,400+", floodlitTurfs: 18, avgRating: "4.9" },
    },
    user: userProfile,
    passes: userPasses,
    walletBalanceInr,
  });
});
