import { NextResponse } from "next/server";
import { dbQueryOne } from "@/lib/db";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { buildMatchIcs } from "@/lib/server/ics";

export const GET = withApiHandler("passes.ics", async (_req, { params }) => {
  const ticketCode = params?.ticketCode?.trim().toUpperCase();
  if (!ticketCode) throw new AppError("ERR_VALIDATION", "Ticket code is required.", 400);

  const row = await dbQueryOne<{
    ticket_code: string;
    primary_pos: string;
    spots: number;
    title: string;
    format: string;
    starts_at: string;
    duration_mins: number;
    venue_name: string;
    address: string;
    lat: number;
    lng: number;
  }>(
    `select b.ticket_code, b.primary_pos, b.spots,
            g.title, g.format, g.starts_at, g.duration_mins,
            v.name as venue_name, v.address, v.lat, v.lng
       from public.bookings b
       join public.games g on g.id = b.game_id
       join public.venues v on v.id = g.venue_id
      where b.ticket_code = $1
        and b.status in ('CONFIRMED', 'RESERVED_TURF', 'CHECKED_IN')`,
    [ticketCode]
  );

  if (!row) throw new AppError("ERR_NOT_FOUND", "Active match pass not found.", 404);

  const ics = buildMatchIcs({
    ticketCode: row.ticket_code,
    gameTitle: row.title,
    format: row.format,
    venue: row.venue_name,
    address: row.address,
    position: row.primary_pos,
    spots: row.spots,
    startsAtIso: new Date(row.starts_at).toISOString(),
    durationMins: row.duration_mins,
    lat: row.lat,
    lng: row.lng,
  });

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${row.ticket_code}.ics"`,
    },
  });
});
