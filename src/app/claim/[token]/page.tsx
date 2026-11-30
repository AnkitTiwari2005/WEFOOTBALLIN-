import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ClaimWaitlistClient } from "@/components/ui/ClaimWaitlistClient";
import { dbQueryOne } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/env";
import { formatIstMatchLabels } from "@/lib/server/pricing";

export const dynamic = "force-dynamic";

function maskPhone(phoneE164: string): string {
  if (phoneE164.length <= 6) return phoneE164;
  return `${phoneE164.slice(0, 4)}••••${phoneE164.slice(-4)}`;
}

export default async function WaitlistClaimPage({ params }: { params: { token: string } }) {
  const token = decodeURIComponent(params.token).trim();

  if (!isDatabaseConfigured()) {
    return (
      <main className="mx-auto max-w-xl px-6 py-28 text-chalk">
        <Link
          href="/"
          className="mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs text-chalk hover:border-volt"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
        </Link>
        <div className="rounded-3xl border border-line bg-turf p-8 text-center">
          <h1 className="font-display text-3xl uppercase">Database Unavailable</h1>
          <p className="mt-2 text-sm text-mute">Waitlist claim links require live Postgres configuration.</p>
        </div>
      </main>
    );
  }

  const row = await dbQueryOne<{
    id: string;
    player_name: string;
    phone_e164: string;
    preferred_pos: string;
    spots_requested: number;
    status: string;
    offer_expires_at: string | null;
    game_id: string;
    game_title: string;
    game_format: string;
    game_status: string;
    starts_at: string;
    duration_mins: number;
    price_inr: number;
    venue_name: string;
    neighborhood: string;
  }>(
    `select w.id, w.player_name, w.phone_e164, w.preferred_pos, w.spots_requested,
            w.status, w.offer_expires_at,
            g.id as game_id, g.title as game_title, g.format as game_format,
            g.status as game_status, g.starts_at, g.duration_mins, g.price_inr,
            v.name as venue_name, v.neighborhood
       from public.waitlist_entries w
       join public.games g on g.id = w.game_id
       join public.venues v on v.id = g.venue_id
      where w.offer_token = $1`,
    [token]
  );

  if (!row) {
    return (
      <main className="mx-auto max-w-lg px-5 py-24 text-chalk">
        <Link
          href="/#games"
          className="mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs text-chalk hover:border-volt hover:text-volt"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Matchday Board
        </Link>
        <div className="rounded-3xl border border-flare/40 bg-turf p-8 text-center">
          <h1 className="font-display text-3xl uppercase text-flare">Invalid Waitlist Offer</h1>
          <p className="mt-2 text-sm text-mute">
            This claim link does not exist or has already been cleared. Check open matches on the live board.
          </p>
        </div>
      </main>
    );
  }

  const labels = formatIstMatchLabels(new Date(row.starts_at).toISOString());

  return (
    <main className="mx-auto max-w-lg px-5 py-24 text-chalk">
      <Link
        href="/"
        className="mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs text-chalk hover:border-volt hover:text-volt"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Matchday Board
      </Link>

      <ClaimWaitlistClient
        offer={{
          offerToken: token,
          entryStatus: row.status,
          playerName: row.player_name,
          phoneMasked: maskPhone(row.phone_e164),
          preferredPos: row.preferred_pos,
          spotsRequested: row.spots_requested,
          offerExpiresAtIso: row.offer_expires_at ? new Date(row.offer_expires_at).toISOString() : null,
          gameId: row.game_id,
          gameTitle: row.game_title,
          gameFormat: row.game_format,
          gameStatus: row.game_status,
          dateLabel: labels.dateLabel,
          timeLabel: labels.timeLabel,
          durationMins: row.duration_mins,
          venueName: row.venue_name,
          neighborhood: row.neighborhood,
          priceInr: row.price_inr,
        }}
      />
    </main>
  );
}
