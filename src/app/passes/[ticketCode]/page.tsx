import Link from "next/link";
import { ArrowLeft, CalendarPlus, Clock, MapPin, Navigation, ShieldCheck, Users } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/env";
import { formatIstMatchLabels } from "@/lib/server/pricing";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function PassDetailPage({ params }: { params: { ticketCode: string } }) {
  const code = decodeURIComponent(params.ticketCode).toUpperCase();

  if (!isSupabaseConfigured()) {
    return (
      <main className="mx-auto max-w-xl px-6 py-28 text-chalk">
        <Link href="/" className="mb-8 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs text-chalk hover:border-volt">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
        </Link>
        <div className="rounded-3xl border border-line bg-turf p-8 text-center">
          <p className="font-mono text-xs uppercase text-volt">{code}</p>
          <h1 className="mt-2 font-display text-3xl uppercase">Match Pass Preview</h1>
          <p className="mt-3 text-sm text-mute">
            Connect Supabase environment credentials to resolve live boarding passes by ticket URL.
          </p>
        </div>
      </main>
    );
  }

  const db = getSupabaseAdmin();
  const { data: booking } = await db
    .from("bookings")
    .select(
      "ticket_code, contact_name, spots, primary_pos, status, total_inr, pay_method, games(title, format, starts_at, duration_mins, host_display_name, venues(name, address, lat, lng)), booking_slots(team, position, player_display_name)"
    )
    .eq("ticket_code", code)
    .maybeSingle();

  if (!booking || !booking.games) {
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

  const game = booking.games as unknown as {
    title: string;
    format: string;
    starts_at: string;
    duration_mins: number;
    host_display_name: string;
    venues?: { name: string; address: string; lat: number; lng: number };
  };
  const slots = (booking.booking_slots ?? []) as Array<{ team: string; position: string; player_display_name: string }>;
  const labels = formatIstMatchLabels(game.starts_at);
  const mapsUrl = game.venues
    ? `https://maps.google.com/?q=${game.venues.lat},${game.venues.lng}`
    : "https://maps.google.com/?q=Delhi+NCR";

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

          <h1 className="mt-4 font-display text-3xl uppercase leading-none text-chalk">{game.title}</h1>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-mute">
            <MapPin className="h-4 w-4 text-volt" /> {game.venues?.name}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-mute">
            <Clock className="h-4 w-4 text-volt" /> {labels.dateLabel} · {labels.timeLabel} ({game.duration_mins}m)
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
              <strong className="text-chalk">{booking.spots} ({game.format})</strong>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center gap-4 bg-pitch/70 p-6 text-center">
          <div className="rounded-2xl bg-[#F2EEE3] p-3">
            {/* Server-generated SVG QR Code */}
            <img
              src={`/api/passes/${encodeURIComponent(booking.ticket_code)}/qr`}
              alt={`QR Code for ${booking.ticket_code}`}
              width={180}
              height={180}
            />
          </div>
          <div>
            <p className="font-mono text-xl font-bold tracking-wider text-volt">{booking.ticket_code}</p>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-mute">
              <ShieldCheck className="h-3.5 w-3.5 text-volt" /> Host: {game.host_display_name} ·{" "}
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
