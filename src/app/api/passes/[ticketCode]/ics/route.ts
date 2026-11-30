import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { buildMatchIcs } from "@/lib/server/ics";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const GET = withApiHandler("passes.ics", async (_req, { params }) => {
  const ticketCode = params?.ticketCode?.trim().toUpperCase();
  if (!ticketCode) {
    throw new AppError("ERR_VALIDATION", "Ticket code is required.", 400);
  }

  if (!isSupabaseConfigured()) {
    throw new AppError("ERR_SERVICE_UNCONFIGURED", "Pass calendar sync requires database configuration.", 503);
  }

  const db = getSupabaseAdmin();
  const { data: booking } = await db
    .from("bookings")
    .select("ticket_code, primary_pos, spots, status, games(title, format, starts_at, duration_mins, venues(name, address, lat, lng))")
    .eq("ticket_code", ticketCode)
    .in("status", ["CONFIRMED", "RESERVED_TURF", "CHECKED_IN"])
    .maybeSingle();

  if (!booking || !booking.games) {
    throw new AppError("ERR_NOT_FOUND", "Active match pass not found.", 404);
  }

  const g = booking.games as unknown as {
    title: string;
    format: string;
    starts_at: string;
    duration_mins: number;
    venues?: { name: string; address: string; lat: number; lng: number };
  };

  const ics = buildMatchIcs({
    ticketCode: booking.ticket_code,
    gameTitle: g.title,
    format: g.format,
    venue: g.venues?.name ?? "Delhi NCR Turf",
    address: g.venues?.address,
    position: booking.primary_pos,
    spots: booking.spots,
    startsAtIso: g.starts_at,
    durationMins: g.duration_mins,
    lat: g.venues?.lat,
    lng: g.venues?.lng,
  });

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${booking.ticket_code}.ics"`,
    },
  });
});
