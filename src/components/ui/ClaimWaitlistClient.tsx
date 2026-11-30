"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Calendar, CalendarPlus, Check, Clock, ExternalLink, MapPin, ShieldCheck, Timer, Zap } from "lucide-react";
import { openRazorpayCheckoutModal } from "@/lib/client/razorpay";
import { PassQrCode } from "@/components/ui/PassQrCode";

export interface WaitlistClaimOffer {
  offerToken: string;
  entryStatus: string;
  playerName: string;
  phoneMasked: string;
  preferredPos: string;
  spotsRequested: number;
  offerExpiresAtIso: string | null;
  gameId: string;
  gameTitle: string;
  gameFormat: string;
  gameStatus: string;
  dateLabel: string;
  timeLabel: string;
  durationMins: number;
  venueName: string;
  neighborhood: string;
  priceInr: number;
}

export function ClaimWaitlistClient({ offer }: { offer: WaitlistClaimOffer }) {
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [secondsLeft, setSecondsLeft] = useState(() => {
    if (!offer.offerExpiresAtIso) return 0;
    return Math.max(0, Math.floor((new Date(offer.offerExpiresAtIso).getTime() - Date.now()) / 1000));
  });
  const [submitting, setSubmitting] = useState(false);
  const [statusNote, setStatusNote] = useState("");
  const [error, setError] = useState("");
  const [claimedPass, setClaimedPass] = useState<{
    ticketCode: string;
    totalInr: number;
    qrPayload?: string;
  } | null>(null);

  useEffect(() => {
    if (!offer.offerExpiresAtIso || offer.entryStatus !== "OFFERED") return;
    const iv = setInterval(() => {
      const rem = Math.max(0, Math.floor((new Date(offer.offerExpiresAtIso!).getTime() - Date.now()) / 1000));
      setSecondsLeft(rem);
    }, 1000);
    return () => clearInterval(iv);
  }, [offer.offerExpiresAtIso, offer.entryStatus]);

  const totalInr = offer.priceInr * offer.spotsRequested;
  const expired = offer.entryStatus !== "OFFERED" || (offer.offerExpiresAtIso !== null && secondsLeft === 0);
  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const secs = String(secondsLeft % 60).padStart(2, "0");

  const handleClaim = async () => {
    setError("");
    setSubmitting(true);
    try {
      setStatusNote("Locking priority spot...");
      const claimRes = await fetch("/api/waitlist/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offerToken: offer.offerToken,
          idempotencyKey,
        }),
      });
      const claimJson = (await claimRes.json()) as {
        ok?: boolean;
        booking?: {
          bookingId: string;
          ticketCode: string;
          totalInr: number;
          qrPayload?: string;
          razorpayOrderId?: string;
          razorpayKeyId?: string;
        };
        error?: { message?: string };
      };

      if (!claimRes.ok || !claimJson.ok || !claimJson.booking) {
        setError(claimJson.error?.message ?? "Could not claim this spot.");
        return;
      }

      const b = claimJson.booking;

      if (b.totalInr > 0) {
        if (!b.razorpayOrderId || !b.razorpayKeyId) {
          setError("Payment gateway key missing. Contact WEFOOTBALLIN ops.");
          return;
        }
        setStatusNote("Complete UPI / Card checkout in Razorpay...");
        const rzpSuccess = await openRazorpayCheckoutModal({
          keyId: b.razorpayKeyId,
          orderId: b.razorpayOrderId,
          amountInr: b.totalInr,
          ticketCode: b.ticketCode,
          matchTitle: offer.gameTitle,
          contactName: offer.playerName,
          contactPhone: "",
        });

        setStatusNote("Verifying payment & issuing match pass...");
        const verifyRes = await fetch("/api/bookings/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpayOrderId: rzpSuccess.razorpay_order_id,
            razorpayPaymentId: rzpSuccess.razorpay_payment_id,
            razorpaySignature: rzpSuccess.razorpay_signature,
          }),
        });
        const verifyJson = (await verifyRes.json()) as { ok?: boolean; error?: { message?: string } };
        if (!verifyRes.ok || !verifyJson.ok) {
          setError(verifyJson.error?.message ?? "Payment verification failed.");
          return;
        }
      }

      setClaimedPass({
        ticketCode: b.ticketCode,
        totalInr: b.totalInr,
        qrPayload: b.qrPayload,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment cancelled or failed. Retry before timer expires.");
    } finally {
      setSubmitting(false);
      setStatusNote("");
    }
  };

  if (claimedPass) {
    const passHref = `/passes/${encodeURIComponent(claimedPass.ticketCode)}`;
    const qrValue =
      claimedPass.qrPayload ||
      `${typeof window !== "undefined" ? window.location.origin : ""}${passHref}`;

    return (
      <div className="overflow-hidden rounded-3xl border border-volt/35 bg-turf shadow-2xl">
        <div className="border-b border-dashed border-line p-6">
          <div className="flex items-center gap-3 rounded-2xl border border-volt/35 bg-volt/10 p-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-volt text-pitch">
              <Check className="h-5 w-5" />
            </div>
            <div>
              <p className="font-display text-lg uppercase text-chalk">Spot Claimed &amp; Locked</p>
              <p className="text-xs text-mute">Arrive 10 mins before kickoff for bib draft.</p>
            </div>
          </div>

          <h1 className="mt-5 font-display text-3xl uppercase text-chalk">{offer.gameTitle}</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-mute">
            <MapPin className="h-4 w-4 text-volt" /> {offer.venueName}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-mute">
            <Clock className="h-4 w-4 text-volt" /> {offer.dateLabel} · {offer.timeLabel}
          </p>
        </div>

        <div className="flex flex-col items-center gap-4 bg-pitch/70 p-6 text-center">
          <div className="rounded-2xl bg-[#F2EEE3] p-2.5">
            <PassQrCode value={qrValue} size={152} />
          </div>
          <div>
            <span className="font-mono text-[10px] uppercase tracking-widest text-mute">MATCH PASS CODE</span>
            <p className="mt-0.5 font-mono text-xl font-bold tracking-wider text-volt">{claimedPass.ticketCode}</p>
            <p className="mt-1 text-xs text-mute">Paid: ₹{claimedPass.totalInr}</p>
          </div>
          <div className="grid w-full grid-cols-2 gap-3 pt-2">
            <a
              href={`/api/passes/${encodeURIComponent(claimedPass.ticketCode)}/ics`}
              className="flex items-center justify-center gap-2 rounded-full border border-line bg-turf py-3 text-xs font-semibold text-chalk hover:border-volt"
            >
              <CalendarPlus className="h-4 w-4 text-volt" /> .ICS Invite
            </a>
            <Link
              href={passHref}
              className="flex items-center justify-center gap-2 rounded-full bg-volt py-3 text-xs font-bold uppercase text-pitch hover:bg-chalk"
            >
              Full Pass <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-3xl border border-line bg-turf shadow-2xl">
      <div className="border-b border-line p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-volt/40 bg-volt/10 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-volt">
            <Zap className="h-3.5 w-3.5" /> Priority Waitlist Offer
          </span>
          {offer.entryStatus === "OFFERED" && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs font-bold ${
                secondsLeft > 0 ? "bg-volt/15 text-volt" : "bg-flare/15 text-flare"
              }`}
            >
              <Timer className="h-3.5 w-3.5" /> {secondsLeft > 0 ? `${mins}:${secs} left` : "OFFER EXPIRED"}
            </span>
          )}
        </div>

        <h1 className="mt-4 font-display text-3xl uppercase leading-none text-chalk">{offer.gameTitle}</h1>
        <p className="mt-2 flex items-center gap-1.5 text-sm text-mute">
          <MapPin className="h-4 w-4 text-volt" /> {offer.venueName} · {offer.neighborhood}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-mute">
          <Calendar className="h-4 w-4 text-volt" /> {offer.dateLabel} · {offer.timeLabel} ({offer.durationMins}m · {offer.gameFormat})
        </p>
      </div>

      <div className="space-y-5 p-6">
        <div className="grid grid-cols-3 gap-3 rounded-2xl border border-line bg-pitch/70 p-4 font-mono text-xs">
          <div>
            <span className="block text-[10px] text-mute">PLAYER</span>
            <strong className="text-chalk">{offer.playerName}</strong>
          </div>
          <div>
            <span className="block text-[10px] text-mute">WHATSAPP</span>
            <strong className="text-chalk">{offer.phoneMasked}</strong>
          </div>
          <div>
            <span className="block text-[10px] text-mute">SPOT / POS</span>
            <strong className="text-volt">
              {offer.spotsRequested} × {offer.preferredPos}
            </strong>
          </div>
        </div>

        {offer.entryStatus === "CLAIMED" ? (
          <div className="rounded-2xl border border-volt/40 bg-volt/10 p-4 text-sm text-chalk">
            This waitlist offer has already been claimed! Check your WhatsApp or Open My Passes on the home board.
          </div>
        ) : expired || offer.gameStatus !== "SCHEDULED" ? (
          <div className="space-y-3 rounded-2xl border border-flare/40 bg-flare/10 p-4 text-sm text-flare">
            <p className="font-semibold">
              {offer.gameStatus !== "SCHEDULED"
                ? "This match is no longer open for registration."
                : "This 20-minute claim window has expired and moved to the next waiter."}
            </p>
            <Link
              href="/#games"
              className="inline-flex items-center gap-2 rounded-full bg-turf px-4 py-2 font-mono text-xs uppercase text-chalk hover:text-volt"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Browse Tonight&apos;s Other Matches
            </Link>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between rounded-2xl border border-line bg-pitch/80 px-4 py-3">
              <div>
                <span className="block font-mono text-[10px] uppercase tracking-wider text-mute">TOTAL PAYABLE</span>
                <span className="font-display text-3xl text-chalk">₹{totalInr}</span>
              </div>
              <div className="text-right font-mono text-[11px] text-mute">
                <p>{offer.spotsRequested} spot × ₹{offer.priceInr}</p>
                <p className="text-volt">10-min Razorpay hold lock</p>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-flare/50 bg-flare/10 px-4 py-3 text-xs text-flare">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={handleClaim}
              className="flex h-13 w-full items-center justify-center gap-2 rounded-full bg-volt py-3.5 font-display text-xl uppercase tracking-wider text-pitch transition-all hover:bg-chalk disabled:opacity-60"
            >
              {submitting ? statusNote || "Processing..." : `Claim Spot & Pay ₹${totalInr}`}
            </button>

            <p className="flex items-center justify-center gap-1.5 text-center font-mono text-[11px] text-mute">
              <ShieldCheck className="h-3.5 w-3.5 text-volt" /> Verified UPI / Card checkout via Razorpay
            </p>
          </>
        )}
      </div>
    </div>
  );
}
