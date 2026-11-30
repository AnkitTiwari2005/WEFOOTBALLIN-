import { NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { getSessionUser } from "@/lib/server/auth";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { formatIstMatchLabels } from "@/lib/server/pricing";

export const dynamic = "force-dynamic";

export const GET = withApiHandler("host.games", async (_req, { requestId }) => {
  const user = await getSessionUser();
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Host sign-in required.", 401);
  if (user.role !== "host" && user.role !== "ops_admin") {
    throw new AppError("ERR_FORBIDDEN", "Host or ops admin role required.", 403);
  }

  const gamesQuery =
    user.role === "ops_admin"
      ? `select g.id, g.title, g.format, g.skill, g.starts_at, g.duration_mins, g.price_inr, g.capacity,
                g.status, g.host_id, g.host_display_name, g.weather_note,
                v.name as venue_name, v.neighborhood, v.zone
           from public.games g
           join public.venues v on v.id = g.venue_id
          where g.status in ('SCHEDULED', 'IN_PROGRESS', 'RAIN_DELAYED', 'COMPLETED')
          order by case when g.status = 'COMPLETED' then 1 else 0 end asc, g.starts_at asc
          limit 40`
      : `select g.id, g.title, g.format, g.skill, g.starts_at, g.duration_mins, g.price_inr, g.capacity,
                g.status, g.host_id, g.host_display_name, g.weather_note,
                v.name as venue_name, v.neighborhood, v.zone
           from public.games g
           join public.venues v on v.id = g.venue_id
          where g.host_id = $1
            and g.status in ('SCHEDULED', 'IN_PROGRESS', 'RAIN_DELAYED', 'COMPLETED')
          order by case when g.status = 'COMPLETED' then 1 else 0 end asc, g.starts_at asc
          limit 30`;

  const gameRows = await dbQuery<{
    id: string;
    title: string;
    format: string;
    skill: string;
    starts_at: string;
    duration_mins: number;
    price_inr: number;
    capacity: number;
    status: string;
    host_id: string | null;
    host_display_name: string;
    weather_note: string | null;
    venue_name: string;
    neighborhood: string;
    zone: string;
  }>(gamesQuery, user.role === "ops_admin" ? [] : [user.id]);

  const gameIds = gameRows.map((g) => g.id);
  let bookingsByGame: Record<
    string,
    Array<{
      bookingId: string;
      ticketCode: string;
      userId: string | null;
      contactName: string;
      contactPhone: string;
      primaryPos: string;
      spots: number;
      payMethod: string;
      status: string;
      totalInr: number;
      turfCollectedInr: number;
      turfCollectedMode: string | null;
      checkedInAt: string | null;
      teams: string[];
    }>
  > = {};

  if (gameIds.length > 0) {
    const [bookingRows, slotRows] = await Promise.all([
      dbQuery<{
        id: string;
        game_id: string;
        ticket_code: string;
        user_id: string | null;
        contact_name: string;
        contact_phone_e164: string;
        primary_pos: string;
        spots: number;
        pay_method: string;
        status: string;
        total_inr: number;
        turf_collected_inr: number;
        turf_collected_mode: string | null;
        checked_in_at: string | null;
      }>(
        `select b.id, b.game_id, b.ticket_code, b.user_id, b.contact_name, b.contact_phone_e164,
                b.primary_pos, b.spots, b.pay_method, b.status, b.total_inr,
                coalesce(b.turf_collected_inr, 0) as turf_collected_inr,
                b.turf_collected_mode, b.checked_in_at
           from public.bookings b
          where b.game_id = any($1::uuid[])
            and b.status in ('CONFIRMED', 'RESERVED_TURF', 'CHECKED_IN', 'NO_SHOW', 'HOLD')
          order by
            case b.status
              when 'RESERVED_TURF' then 0
              when 'CONFIRMED' then 1
              when 'CHECKED_IN' then 2
              else 3
            end asc,
            b.created_at asc`,
        [gameIds]
      ),
      dbQuery<{ booking_id: string; team: string }>(
        `select booking_id, team
           from public.booking_slots
          where game_id = any($1::uuid[]) and booking_id is not null
          order by slot_index asc`,
        [gameIds]
      ),
    ]);

    const teamMap = new Map<string, string[]>();
    for (const s of slotRows) {
      const list = teamMap.get(s.booking_id) ?? [];
      if (!list.includes(s.team)) list.push(s.team);
      teamMap.set(s.booking_id, list);
    }

    bookingsByGame = {};
    for (const b of bookingRows) {
      const arr = bookingsByGame[b.game_id] ?? [];
      arr.push({
        bookingId: b.id,
        ticketCode: b.ticket_code,
        userId: b.user_id,
        contactName: b.contact_name,
        contactPhone: b.contact_phone_e164,
        primaryPos: b.primary_pos,
        spots: b.spots,
        payMethod: b.pay_method,
        status: b.status,
        totalInr: b.total_inr,
        turfCollectedInr: b.turf_collected_inr,
        turfCollectedMode: b.turf_collected_mode,
        checkedInAt: b.checked_in_at ? new Date(b.checked_in_at).toISOString() : null,
        teams: teamMap.get(b.id) ?? [],
      });
      bookingsByGame[b.game_id] = arr;
    }
  }

  const games = gameRows.map((g) => {
    const labels = formatIstMatchLabels(new Date(g.starts_at).toISOString());
    const bookings = bookingsByGame[g.id] ?? [];
    return {
      id: g.id,
      title: g.title,
      format: g.format,
      skill: g.skill,
      dateLabel: labels.dateLabel,
      timeLabel: labels.timeLabel,
      durationMins: g.duration_mins,
      priceInr: g.price_inr,
      capacity: g.capacity,
      status: g.status,
      hostDisplayName: g.host_display_name,
      weatherNote: g.weather_note,
      venueName: g.venue_name,
      neighborhood: g.neighborhood,
      zone: g.zone,
      bookings,
    };
  });

  return NextResponse.json({
    ok: true,
    requestId,
    actor: { id: user.id, role: user.role, fullName: user.fullName },
    games,
  });
});
