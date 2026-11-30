import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery, dbQueryOne, withDbTransaction } from "@/lib/db";
import { getSessionUser } from "@/lib/server/auth";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { formatIstMatchLabels } from "@/lib/server/pricing";

export const dynamic = "force-dynamic";

const CreateGameSchema = z.object({
  title: z.string().trim().min(3).max(100),
  venueId: z.string().uuid(),
  hostId: z.string().uuid().optional().nullable(),
  hostDisplayName: z.string().trim().min(2).max(60).optional(),
  hostTag: z.string().trim().min(2).max(40).optional().default("Verified Host"),
  startsAtIso: z.string().datetime({ offset: true }),
  durationMins: z.number().int().min(30).max(180).default(60),
  format: z.enum(["5v5", "6v6", "7v7", "9v9"]),
  skill: z.enum(["Casual", "Intermediate", "Competitive", "Women's Only"]),
  priceInr: z.number().int().min(0).max(5000),
  capacity: z.number().int().min(6).max(26),
  allowPayAtTurf: z.boolean().optional().default(true),
  isFeatured: z.boolean().optional().default(false),
  vibeNote: z.string().trim().max(240).optional().nullable(),
  hostInquiryId: z.string().uuid().optional().nullable(),
});

function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "match"}-${randomBytes(2).toString("hex")}`;
}

export const GET = withApiHandler("admin.games.list", async (_req, { requestId }) => {
  const user = await getSessionUser();
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Ops admin login required.", 401);
  if (user.role !== "ops_admin") throw new AppError("ERR_FORBIDDEN", "Ops admin role required.", 403);

  const [gameRows, venueRows, hostRows, weatherRow] = await Promise.all([
    dbQuery<{
      id: string;
      title: string;
      starts_at: string;
      duration_mins: number;
      format: string;
      skill: string;
      price_inr: number;
      capacity: number;
      filled_count: number;
      status: string;
      host_id: string | null;
      host_display_name: string;
      weather_note: string | null;
      is_featured: boolean;
      allow_pay_at_turf: boolean;
      venue_id: string;
      venue_name: string;
      zone: string;
    }>(
      `select g.id, g.title, g.starts_at, g.duration_mins, g.format, g.skill, g.price_inr, g.capacity,
              coalesce((
                select count(*)::int
                  from public.booking_slots bs
                  left join public.bookings bk on bk.id = bs.booking_id
                 where bs.game_id = g.id
                   and (bs.is_seed or bk.status in ('CONFIRMED', 'RESERVED_TURF', 'CHECKED_IN', 'HOLD'))
              ), 0) as filled_count,
              g.status, g.host_id, g.host_display_name, g.weather_note, g.is_featured, g.allow_pay_at_turf,
              g.venue_id, v.name as venue_name, v.zone
         from public.games g
         join public.venues v on v.id = g.venue_id
        order by case when g.status in ('SCHEDULED', 'IN_PROGRESS', 'RAIN_DELAYED') then 0 else 1 end asc,
                 g.starts_at desc
        limit 60`
    ),
    dbQuery<{ id: string; name: string; neighborhood: string; zone: string; surface: string; hourly_rent_inr: number }>(
      `select id, name, neighborhood, zone, surface, hourly_rent_inr
         from public.venues
        where is_active = true
        order by zone asc, name asc`
    ),
    dbQuery<{ id: string; full_name: string; phone_e164: string; role: string; host_bio_tag: string | null }>(
      `select id, full_name, phone_e164, role, host_bio_tag
         from public.profiles
        where role in ('host', 'ops_admin')
        order by role desc, full_name asc`
    ),
    dbQueryOne<{ value: { state: string; label: string; alertBanner: string | null } }>(
      `select value from public.platform_settings where key = 'pitch_weather_status'`
    ),
  ]);

  return NextResponse.json({
    ok: true,
    requestId,
    games: gameRows.map((g) => {
      const labels = formatIstMatchLabels(new Date(g.starts_at).toISOString());
      return {
        id: g.id,
        title: g.title,
        startsAtIso: new Date(g.starts_at).toISOString(),
        dateLabel: labels.dateLabel,
        timeLabel: labels.timeLabel,
        durationMins: g.duration_mins,
        format: g.format,
        skill: g.skill,
        priceInr: g.price_inr,
        capacity: g.capacity,
        filled: g.filled_count,
        status: g.status,
        hostId: g.host_id,
        hostDisplayName: g.host_display_name,
        weatherNote: g.weather_note,
        isFeatured: g.is_featured,
        allowPayAtTurf: g.allow_pay_at_turf,
        venueId: g.venue_id,
        venueName: g.venue_name,
        zone: g.zone,
      };
    }),
    venues: venueRows,
    hosts: hostRows,
    weatherStatus: weatherRow?.value ?? { state: "dry", label: "All Pitches Dry", alertBanner: null },
  });
});

export const POST = withApiHandler("admin.games.create", async (req, { requestId }) => {
  const user = await getSessionUser();
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Ops admin login required.", 401);
  if (user.role !== "ops_admin") throw new AppError("ERR_FORBIDDEN", "Ops admin role required.", 403);

  const raw = await req.json().catch(() => null);
  const input = CreateGameSchema.parse(raw);

  const venue = await dbQueryOne<{ id: string; default_amenities: unknown }>(
    `select id, default_amenities from public.venues where id = $1 and is_active = true`,
    [input.venueId]
  );
  if (!venue) throw new AppError("ERR_NOT_FOUND", "Selected venue not found.", 404);

  const assignedHostId = input.hostId ?? user.id;
  const hostProfile = await dbQueryOne<{ full_name: string; host_bio_tag: string | null }>(
    `select full_name, host_bio_tag from public.profiles where id = $1`,
    [assignedHostId]
  );

  const created = await withDbTransaction(async (client) => {
    const slug = slugifyTitle(input.title);
    const ins = await client.query<{ id: string; slug: string; title: string }>(
      `insert into public.games (
         slug, title, venue_id, host_id, host_display_name, host_tag,
         starts_at, duration_mins, format, skill, price_inr, capacity,
         status, allow_pay_at_turf, is_featured, vibe_note, host_inquiry_id, amenities
       ) values (
         $1, $2, $3::uuid, $4::uuid, $5, $6,
         $7::timestamptz, $8, $9::match_format, $10::skill_tier, $11, $12,
         'SCHEDULED', $13, $14, $15, $16::uuid, $17::jsonb
       )
       returning id, slug, title`,
      [
        slug,
        input.title,
        input.venueId,
        assignedHostId,
        input.hostDisplayName || hostProfile?.full_name || "WEFOOTBALLIN Host",
        input.hostTag || hostProfile?.host_bio_tag || "Verified Host",
        input.startsAtIso,
        input.durationMins,
        input.format,
        input.skill,
        input.priceInr,
        input.capacity,
        input.allowPayAtTurf,
        input.isFeatured,
        input.vibeNote ?? null,
        input.hostInquiryId ?? null,
        JSON.stringify(Array.isArray(venue.default_amenities) ? venue.default_amenities : ["FIFA Turf", "Floodlights"]),
      ]
    );

    const newGame = ins.rows[0];
    if (input.hostInquiryId) {
      await client.query(
        `update public.host_inquiries
            set status = 'CONVERTED',
                converted_game_id = $2::uuid
          where id = $1::uuid`,
        [input.hostInquiryId, newGame.id]
      );
    }
    return newGame;
  });

  return NextResponse.json({ ok: true, requestId, game: created }, { status: 201 });
});
