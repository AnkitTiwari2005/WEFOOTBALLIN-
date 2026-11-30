import { NextResponse } from "next/server";
import { dbQuery, dbQueryOne } from "@/lib/db";
import { getEnv, isDatabaseConfigured } from "@/lib/env";
import { getSessionUser } from "@/lib/server/auth";
import { withApiHandler } from "@/lib/server/errors";
import { formatIstMatchLabels } from "@/lib/server/pricing";
import { COMMUNITY_VOICES, GAMES, LEADERBOARD, TOURNAMENTS } from "@/lib/data";

export const dynamic = "force-dynamic";

export const GET = withApiHandler("bootstrap", async (_req, { requestId }) => {
  if (!isDatabaseConfigured()) {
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

  const user = await getSessionUser();

  const [gameRows, rosterRows, tourneyRows, teamRows, lbRows, voiceRows, settingRows] = await Promise.all([
    dbQuery<{
      id: string;
      slug: string;
      title: string;
      venue_name: string;
      neighborhood: string;
      zone: string;
      surface: string;
      lat: number;
      lng: number;
      starts_at: string;
      duration_mins: number;
      format: string;
      skill: string;
      price_inr: number;
      capacity: number;
      reserved_count: number;
      status: string;
      allow_pay_at_turf: boolean;
      host_display_name: string;
      host_tag: string;
      amenities: string[];
      is_featured: boolean;
      vibe_note: string;
    }>(
      `select g.*, v.name as venue_name, v.neighborhood, v.zone, v.surface, v.lat, v.lng
         from public.games g
         join public.venues v on v.id = g.venue_id
        where g.is_private = false
          and g.starts_at >= now() - interval '2 hours'
        order by g.starts_at asc`
    ),
    dbQuery<{ game_id: string; name: string; initials: string; pos: string; team: string; matches: number }>(
      `select game_id, name, initials, pos, team, matches from public.v_public_game_roster`
    ),
    dbQuery<{
      id: string;
      slug: string;
      name: string;
      season: string;
      tagline: string;
      zone: string;
      venue_name: string;
      format_label: string;
      teams_count: number;
      entry_fee_inr: number;
      prize_pool_label: string;
      status: string;
      date_range_label: string;
      allow_solo_draft: boolean;
      gst_invoice_available: boolean;
      perks: string[];
      highlight_label: string;
      highlight_value: string;
      top_scorer_name: string;
      top_scorer_team: string;
      top_scorer_goals: number;
    }>(`select * from public.tournaments order by sort_order asc`),
    dbQuery<{ tournament_id: string; name: string; played: number; gf: number; ga: number; pts: number; sort_pos: number }>(
      `select tournament_id, name, played, gf, ga, pts, sort_pos
         from public.tournament_teams
        order by pts desc, (gf - ga) desc, sort_pos asc`
    ),
    dbQuery<{
      name: string;
      handle: string;
      zone: string;
      pos: string;
      goals: number;
      clean_sheets: number;
      appearances: number;
      rating: string;
    }>(
      `select name, handle, zone, pos, goals, clean_sheets, appearances, rating::text
         from public.v_season_leaderboard
        order by goals desc, clean_sheets desc
        limit 12`
    ),
    dbQuery<{ quote: string; author: string; role_label: string; zone: string }>(
      `select quote, author, role_label, zone from public.testimonials where is_featured = true order by sort_order asc`
    ),
    dbQuery<{ key: string; value: unknown }>(`select key, value from public.platform_settings`),
  ]);

  const rosterByGame = new Map<string, Array<{ name: string; initials: string; pos: string; team: string; matches: number }>>();
  rosterRows.forEach((r) => {
    const arr = rosterByGame.get(r.game_id) ?? [];
    arr.push({ name: r.name, initials: r.initials, pos: r.pos, team: r.team, matches: r.matches });
    rosterByGame.set(r.game_id, arr);
  });

  const games = gameRows.map((g) => {
    const labels = formatIstMatchLabels(new Date(g.starts_at).toISOString());
    return {
      id: g.id,
      slug: g.slug,
      title: g.title,
      venue: g.venue_name,
      neighborhood: g.neighborhood,
      zone: g.zone,
      startsAtIso: new Date(g.starts_at).toISOString(),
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
      surface: g.surface,
      amenities: g.amenities ?? [],
      featured: g.is_featured,
      lat: g.lat,
      lng: g.lng,
      coordinates: `${g.lat.toFixed(4)}° N, ${g.lng.toFixed(4)}° E`,
      vibeNote: g.vibe_note,
      roster: rosterByGame.get(g.id) ?? [],
    };
  });

  const teamsByTourney = new Map<string, Array<{ pos: number; team: string; p: number; gd: string; pts: number }>>();
  teamRows.forEach((t) => {
    const arr = teamsByTourney.get(t.tournament_id) ?? [];
    const gdNum = (t.gf ?? 0) - (t.ga ?? 0);
    arr.push({
      pos: arr.length + 1,
      team: t.name,
      p: t.played,
      gd: gdNum > 0 ? `+${gdNum}` : `${gdNum}`,
      pts: t.pts,
    });
    teamsByTourney.set(t.tournament_id, arr);
  });

  const tournaments = tourneyRows.map((t) => ({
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

  const settingsMap = Object.fromEntries(settingRows.map((s) => [s.key, s.value]));

  let passes: unknown[] = [];
  let walletBalanceInr = 0;

  if (user) {
    const [passRows, walletRow] = await Promise.all([
      dbQuery<{
        id: string;
        game_id: string;
        ticket_code: string;
        qr_hmac: string;
        contact_name: string;
        contact_phone_e164: string;
        primary_pos: string;
        spots: number;
        total_inr: number;
        status: string;
        pay_method: string;
        created_at: string;
        game_title: string;
        venue_name: string;
        format: string;
        starts_at: string;
      }>(
        `select b.id, b.game_id, b.ticket_code, b.qr_hmac, b.contact_name, b.contact_phone_e164,
                b.primary_pos, b.spots, b.total_inr, b.status, b.pay_method, b.created_at,
                g.title as game_title, g.format, g.starts_at, v.name as venue_name
           from public.bookings b
           join public.games g on g.id = b.game_id
           join public.venues v on v.id = g.venue_id
          where b.user_id = $1
            and b.status in ('CONFIRMED', 'RESERVED_TURF', 'CHECKED_IN', 'REFUND_PENDING')
          order by b.created_at desc`,
        [user.id]
      ),
      dbQueryOne<{ balance_inr: number }>(
        `select balance_inr from public.v_user_wallet_balance where user_id = $1`,
        [user.id]
      ),
    ]);

    walletBalanceInr = walletRow?.balance_inr ?? 0;
    const appUrl = getEnv().NEXT_PUBLIC_APP_URL;
    passes = passRows.map((p) => {
      const l = formatIstMatchLabels(new Date(p.starts_at).toISOString());
      return {
        id: p.id,
        gameId: p.game_id,
        gameTitle: p.game_title,
        venue: p.venue_name,
        dateLabel: l.dateLabel,
        timeLabel: l.timeLabel,
        format: p.format,
        playerName: p.contact_name,
        phone: p.contact_phone_e164,
        position: p.primary_pos,
        spots: p.spots,
        totalPaid: p.total_inr,
        status: p.status,
        payMethod: p.pay_method,
        createdAt: new Date(p.created_at).toISOString(),
        ticketCode: p.ticket_code,
        qrPayload: `${appUrl}/verify?code=${encodeURIComponent(p.ticket_code)}&g=${encodeURIComponent(p.game_id)}&s=${encodeURIComponent(p.qr_hmac)}`,
      };
    });
  }

  return NextResponse.json({
    ok: true,
    requestId,
    mode: "postgres",
    games,
    tournaments,
    leaderboard: lbRows.map((r, i) => ({
      rank: i + 1,
      name: r.name,
      handle: r.handle,
      zone: r.zone,
      pos: r.pos,
      goals: r.goals,
      cleanSheets: r.clean_sheets,
      appearances: r.appearances,
      rating: r.rating,
    })),
    communityVoices: voiceRows.map((v) => ({
      quote: v.quote,
      author: v.author,
      role: v.role_label,
      zone: v.zone,
    })),
    settings: {
      pitchWeather: settingsMap.pitch_weather_status ?? { state: "dry", label: "All Pitches Dry", alertBanner: null },
      season: settingsMap.active_season ?? { name: "Season 04", label: "SEASON 04 LIVE · DELHI NCR" },
      weather: settingsMap.weather_telemetry ?? { tempC: 21, condition: "CLEAR NIGHT", surfaceLabel: "FIFA PRO TURF" },
      totals: settingsMap.legacy_totals ?? { gamesPerMonth: "120+", verifiedPlayers: "2,400+", floodlitTurfs: 18, avgRating: "4.9" },
    },
    user,
    passes,
    walletBalanceInr,
  });
});
