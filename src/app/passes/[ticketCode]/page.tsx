import Link from "next/link";
import { ArrowLeft, CalendarPlus, Clock, MapPin, Navigation, ShieldCheck, Users } from "lucide-react";
import { PassQrCode } from "@/components/ui/PassQrCode";
import { dbQuery, dbQueryOne } from "@/lib/db";
import { getEnv, isDatabaseConfigured } from "@/lib/env";
import { signQrPayload } from "@/lib/server/crypto";
import { formatIstMatchLabels } from "@/lib/server/pricing";

export const dynamic = "force-dynamic";

export default async function PassDetailPage({ params }: { params: { ticketCode: string } }) {
  const code = decodeURIComponent(params.ticketCode).toUpperCase();

  if (!isDatabaseConfigured()) {
    return (
      <main className="mx-auto max-w-xl px-6 py-28 text-chalk">
        <Link href="/" className="mb-8 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs text-chalk hover:border-volt">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
        </Link>
        <div className="rounded-3xl border border-line bg-turf p-8 text-center">
          <p className="font-mono text-xs uppercase text-volt">{code}</p>
          <h1 className="mt-2 font-display text-3xl uppercase">Database Required</h1>
        </div>
      </main>
    );
  }

  const booking = await dbQueryOne<{
    id: string;
    game_id: string;
    ticket_code: string;
    qr_hmac: string;
    contact_name: string;
    spots: number;
    primary_pos: string;
    status: string;
    total_inr: number;
    pay_method: string;
    title: string;
    format: string;
    starts_at: string;
    duration_mins: number;
    host_display_name: string;
    venue_name: string;
    lat: number;
    lng: number;
  }>(
    `select b.id, b.game_id, b.ticket_code, b.qr_hmac, b.contact_name, b.spots, b.primary_pos, b.status,
            b.total_inr, b.pay_method, g.title, g.format, g.starts_at, g.duration_mins,
            g.host_display_name, v.name as venue_name, v.lat, v.lng
       from public.bookings b
       join public.games g on g.id = b.game_id
       join public.venues v on v.id = g.venue_id
      where b.ticket_code = $1`,
    [code]
  );

  if (!booking) {
    return (
      <main className="mx-auto max-w-xl px-6 py-28 text-chalk">
        <Link href="/" className="mb-8 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs text-chalk hover:border-volt">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
        </Link>
        <div className="rounded-3xl border border-flare/40 bg-turf p-8 text-center">
          <h1 className="font-display text-3xl uppercase text-flare">Pass Not Found</h1>
          <p className="mt-2 text-sm text-mute">Ticket code {code} does not exist or has expired.</p>
        </div>
      </main>
    );
  }

  const slots = await dbQuery<{ team: string; position: string; player_display_name: string }>(
    `select team, position, player_display_name from public.booking_slots where booking_id = $1 order by slot_index asc`,
    [booking.id]
  );

  const labels = formatIstMatchLabels(new Date(booking.starts_at).toISOString());
  const mapsUrl = `https://maps.google.com/?q=${booking.lat},${booking.lng}`;
  const sig = booking.qr_hmac || signQrPayload(booking.ticket_code, booking.game_id);
  const qrValue = `${getEnv().NEXT_PUBLIC_APP_URL}/verify?code=${encodeURIComponent(booking.ticket_code)}&g=${encodeURIComponent(booking.game_id)}&s=${encodeURIComponent(sig)}`;

  return (
    <main className="mx-auto max-w-lg px-5 py-24 text-chalk">
      <Link href="/" className="mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs text-chalk hover:border-volt hover:text-volt">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Matchday Board
      </Link>

      <div className="overflow-hidden rounded-3xl border border-chalk/20 bg-turf shadow-2xl">
        <div className="border-b border-dashed border-line p-6">
          <div className="flex items-center justify-between">
            <span className="font-display text-xl uppercase text-volt">WEFOOTBALLIN&apos; PASS</span>
            <span className="rounded-full bg-pitch px-3 py-1 font-mono text-xs text-volt">
              {booking.status}
            </span>
          </div>

          <h1 className="mt-4 font-display text-3xl uppercase leading-none text-chalk">{booking.title}</h1>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-mute">
            <MapPin className="h-4 w-4 text-volt" /> {booking.venue_name}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-mute">
            <Clock className="h-4 w-4 text-volt" /> {labels.dateLabel} · {labels.timeLabel} ({booking.duration_mins}m)
          </p>

          <div className="mt-5 grid grid-cols-3 gap-3 rounded-2xl bg-pitch/80 p-3.5 font-mono text-xs">
            <div>
              <span className="block text-[10px] text-mute">PLAYER</span>
              <strong className="text-chalk">{booking.contact_name}</strong>
            </div>
            <div>
              <span className="block text-[10px] text-mute">BIB / POS</span>
              <strong className="text-volt">
                {slots[0]?.team ?? "Draft"} · {booking.primary_pos}
              </strong>
            </div>
            <div>
              <span className="block text-[10px] text-mute">SPOTS</span>
              <strong className="text-chalk">{booking.spots} ({booking.format})</strong>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center gap-4 bg-pitch/70 p-6 text-center">
          <div className="rounded-2xl bg-[#F2EEE3] p-3">
            <PassQrCode value={qrValue} size={180} />
          </div>
          <div>
            <p className="font-mono text-xl font-bold tracking-wider text-volt">{booking.ticket_code}</p>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-mute">
              <ShieldCheck className="h-3.5 w-3.5 text-volt" /> Host: {booking.host_display_name} ·{" "}
              {booking.pay_method === "turf" ? `Pay ₹${booking.total_inr} at turf` : `Paid ₹${booking.total_inr}`}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 rounded-full border border-line bg-turf py-3 text-xs font-semibold text-chalk hover:border-volt hover:text-volt"
        >
          <Navigation className="h-4 w-4 text-volt" /> Open Turf Pin
        </a>
        <a
          href={`/api/passes/${encodeURIComponent(booking.ticket_code)}/ics`}
          className="flex items-center justify-center gap-2 rounded-full bg-volt py-3 text-xs font-bold text-pitch hover:bg-chalk"
        >
          <CalendarPlus className="h-4 w-4" /> Add to Calendar
        </a>
      </div>

      {slots.length > 1 && (
        <div className="mt-5 rounded-2xl border border-line bg-turf/60 p-4">
          <p className="flex items-center gap-1.5 font-mono text-xs uppercase text-volt">
            <Users className="h-3.5 w-3.5" /> Group Lineup Slots
          </p>
          <ul className="mt-2 space-y-1 text-xs text-mute">
            {slots.map((s, idx) => (
              <li key={idx} className="flex justify-between">
                <span className="text-chalk">{s.player_display_name}</span>
                <span className="font-mono">{s.team} · {s.position}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </main>
  );
}
