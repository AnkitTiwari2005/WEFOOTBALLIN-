import Link from "next/link";
import { CheckCircle2, ShieldAlert, ArrowLeft } from "lucide-react";
import { dbQueryOne } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/env";
import { verifyQrPayload } from "@/lib/server/crypto";

export const dynamic = "force-dynamic";

export default async function VerifyQrPage({
  searchParams,
}: {
  searchParams: { code?: string; g?: string; s?: string };
}) {
  const code = (searchParams.code ?? "").trim().toUpperCase();
  const gameId = (searchParams.g ?? "").trim();
  const sig = (searchParams.s ?? "").trim();

  const signatureValid = Boolean(code && gameId && sig && verifyQrPayload(code, gameId, sig));

  let ticketStatus: string | null = null;
  let playerName: string | null = null;
  let matchTitle: string | null = null;

  if (signatureValid && isDatabaseConfigured()) {
    const data = await dbQueryOne<{ status: string; contact_name: string; title: string }>(
      `select b.status, b.contact_name, g.title
         from public.bookings b
         join public.games g on g.id = b.game_id
        where b.ticket_code = $1 and b.game_id = $2::uuid`,
      [code, gameId]
    );
    if (data) {
      ticketStatus = data.status;
      playerName = data.contact_name;
      matchTitle = data.title;
    }
  }

  return (
    <main className="mx-auto max-w-md px-6 py-28 text-chalk">
      <Link href="/" className="mb-8 inline-flex items-center gap-2 rounded-full border border-line bg-turf px-4 py-2 text-xs text-chalk hover:border-volt">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
      </Link>

      <div className="rounded-3xl border border-line bg-turf p-7 text-center shadow-2xl">
        {signatureValid && ticketStatus && ["CONFIRMED", "RESERVED_TURF", "CHECKED_IN"].includes(ticketStatus) ? (
          <>
            <CheckCircle2 className="mx-auto h-12 w-12 text-volt" />
            <p className="mt-3 font-mono text-xs uppercase text-volt">Cryptographic Pass Verified</p>
            <h1 className="mt-1 font-display text-3xl uppercase text-chalk">{code}</h1>
            <p className="mt-2 text-sm text-chalk">{playerName}</p>
            {matchTitle && <p className="text-xs text-mute">{matchTitle}</p>}
            <span className="mt-4 inline-block rounded-full bg-pitch px-4 py-1.5 font-mono text-xs font-bold text-volt">
              STATUS: {ticketStatus}
            </span>
            <div className="mt-5">
              <Link
                href={`/host?code=${encodeURIComponent(code)}&g=${encodeURIComponent(gameId)}&s=${encodeURIComponent(sig)}`}
                className="inline-flex items-center justify-center rounded-full bg-volt px-5 py-2.5 font-mono text-xs font-bold uppercase text-pitch hover:bg-chalk"
              >
                Open in Host Gate Desk
              </Link>
            </div>
          </>
        ) : (
          <>
            <ShieldAlert className="mx-auto h-12 w-12 text-flare" />
            <h1 className="mt-3 font-display text-3xl uppercase text-flare">Invalid / Expired QR</h1>
            <p className="mt-2 text-xs text-mute">
              This pass signature could not be verified or the booking was cancelled.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
