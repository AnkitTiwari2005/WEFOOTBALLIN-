"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  MapPin,
  Clock,
  ShieldCheck,
  Sparkles,
  Check,
  CalendarPlus,
  Copy,
  Users,
  CreditCard,
  Smartphone,
  Banknote,
  ArrowRight,
  Loader2,
  Navigation,
  Wallet,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { PassQrCode } from "@/components/ui/PassQrCode";
import { openRazorpayCheckoutModal } from "@/lib/client/razorpay";
import type { MatchPass, Position } from "@/lib/data";
import { ease } from "@/lib/tokens";

const POSITIONS: { id: Position; label: string; coords: { x: number; y: number } }[] = [
  { id: "GK", label: "Goalkeeper", coords: { x: 14, y: 50 } },
  { id: "DEF", label: "Defender", coords: { x: 32, y: 32 } },
  { id: "MID", label: "Midfielder", coords: { x: 48, y: 62 } },
  { id: "FWD", label: "Forward", coords: { x: 64, y: 42 } },
];

function TacticalPitch({
  roster,
  selectedPos,
  onSelectPos,
}: {
  roster: { name: string; initials: string; pos: Position; team: "Volt" | "Chalk" }[];
  selectedPos: Position;
  onSelectPos: (p: Position) => void;
}) {
  const slotPos = POSITIONS.find((p) => p.id === selectedPos) ?? POSITIONS[2];

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-pitch">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5 text-xs">
        <span className="font-mono uppercase tracking-wider text-mute">Live Pitch Lineup</span>
        <div className="flex items-center gap-3 font-mono text-[10px]">
          <span className="flex items-center gap-1 text-volt">
            <span className="h-2 w-2 rounded-full bg-volt" /> Team Volt
          </span>
          <span className="flex items-center gap-1 text-chalk">
            <span className="h-2 w-2 rounded-full bg-chalk" /> Team Chalk
          </span>
        </div>
      </div>

      <div className="relative aspect-[2/1] w-full bg-[#0c160f] p-2.5">
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden>
          <rect x="6" y="6" width="308" height="168" rx="4" fill="none" stroke="#1f2d23" strokeWidth="1.5" />
          <line x1="160" y1="6" x2="160" y2="174" stroke="#1f2d23" strokeWidth="1.5" />
          <circle cx="160" cy="90" r="28" fill="none" stroke="#1f2d23" strokeWidth="1.5" />
          <circle cx="160" cy="90" r="2.5" fill="#C6FF3D" />
          <rect x="6" y="42" width="44" height="96" fill="none" stroke="#1f2d23" strokeWidth="1.5" />
          <rect x="270" y="42" width="44" height="96" fill="none" stroke="#1f2d23" strokeWidth="1.5" />
        </svg>

        {roster.slice(0, 14).map((player, idx) => {
          const isVolt = player.team === "Volt";
          const col = idx % 3;
          const row = Math.floor(idx / 3);
          const left = isVolt ? 14 + col * 14 : 62 + col * 13;
          const top = 22 + ((row * 26 + idx * 9) % 62);
          return (
            <div
              key={`${player.initials}-${idx}`}
              title={`${player.name} · ${player.pos}`}
              style={{ left: `${left}%`, top: `${top}%` }}
              className={`absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-pitch font-mono text-[9px] font-bold shadow ${
                isVolt ? "bg-volt/90 text-pitch" : "bg-chalk/90 text-pitch"
              }`}
            >
              {player.initials}
            </div>
          );
        })}

        <motion.div
          animate={{ left: `${slotPos.coords.x}%`, top: `${slotPos.coords.y}%` }}
          transition={{ type: "spring", stiffness: 280, damping: 24 }}
          className="absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
        >
          <span className="relative flex h-8 w-8 items-center justify-center rounded-full border-2 border-volt bg-pitch font-mono text-[10px] font-bold text-volt shadow-[0_0_20px_rgba(198,255,61,0.5)]">
            <span className="absolute inset-0 animate-ping rounded-full border border-volt opacity-60" />
            YOU
          </span>
          <span className="mt-1 rounded bg-volt px-1.5 py-0.5 font-mono text-[9px] font-bold text-pitch">
            {selectedPos}
          </span>
        </motion.div>
      </div>

      <div className="grid grid-cols-4 gap-1.5 border-t border-line bg-turf/60 p-2">
        {POSITIONS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelectPos(p.id)}
            className={`rounded-xl py-2 text-center transition-all ${
              selectedPos === p.id ? "bg-volt font-bold text-pitch" : "bg-pitch/60 text-mute hover:text-chalk"
            }`}
          >
            <span className="block font-mono text-xs">{p.id}</span>
            <span className="block text-[10px] opacity-80">{p.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function RegistrationDrawer() {
  const {
    backendMode,
    selectedGame,
    isBookingOpen,
    closeBooking,
    bookMatchDemo,
    addServerPass,
    refreshBootstrap,
    unlockedPromo,
    openPasses,
    openAuth,
    user,
    walletBalanceInr,
    notify,
  } = useApp();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [position, setPosition] = useState<Position>("MID");
  const [spots, setSpots] = useState(1);
  const [promo, setPromo] = useState("");
  const [useWallet, setUseWallet] = useState(false);
  const [payMethod, setPayMethod] = useState<"upi" | "card" | "turf">("upi");
  const [submitting, setSubmitting] = useState(false);
  const [statusNote, setStatusNote] = useState("");
  const [confirmedPass, setConfirmedPass] = useState<MatchPass | null>(null);
  const [error, setError] = useState("");
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    if (isBookingOpen) {
      setConfirmedPass(null);
      setSpots(1);
      setError("");
      setStatusNote("");
      setAttemptKey(crypto.randomUUID());
      if (unlockedPromo && (user || backendMode === "demo")) {
        setPromo("TOPBINS50");
      } else if (!user && backendMode === "postgres" && promo.trim().toUpperCase() === "TOPBINS50") {
        setPromo("");
      }
      if (user?.fullName && !name) setName(user.fullName);
      if (user?.phoneE164 && !phone) setPhone(user.phoneE164);
    }
  }, [isBookingOpen, selectedGame?.id, unlockedPromo, user, backendMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isBookingOpen) closeBooking();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isBookingOpen, closeBooking]);

  if (!selectedGame) return null;

  const spotsLeft = Math.max(0, selectedGame.capacity - selectedGame.filled);
  const isFull = spotsLeft === 0;
  const maxBookable = Math.min(3, Math.max(1, spotsLeft));
  const promoValid = promo.trim().toUpperCase() === "TOPBINS50";
  const promoNeedsAuth = promoValid && !user && backendMode === "postgres";
  const promoUsable = promoValid && !promoNeedsAuth;
  const subtotal = selectedGame.price * spots;
  const discount = promoUsable ? Math.min(50, subtotal) : 0;
  const afterPromo = Math.max(0, subtotal - discount);
  const walletApplied = useWallet && walletBalanceInr > 0 ? Math.min(walletBalanceInr, afterPromo) : 0;
  const total = Math.max(0, afterPromo - walletApplied);
  const mapsUrl =
    selectedGame.lat != null && selectedGame.lng != null
      ? `https://maps.google.com/?q=${selectedGame.lat},${selectedGame.lng}`
      : `https://maps.google.com/?q=${encodeURIComponent(selectedGame.venue)}`;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Enter your name for the matchday roster.");
      return;
    }
    if (phone.trim().length < 10) {
      setError("Enter a valid 10-digit WhatsApp number for turf pin & pass.");
      return;
    }
    if (promoNeedsAuth) {
      setError("Sign in with WhatsApp OTP to redeem TOPBINS50 (-₹50), or clear the promo code to checkout as guest.");
      openAuth();
      return;
    }
    setError("");

    if (backendMode !== "postgres") {
      setSubmitting(true);
      setTimeout(() => {
        setSubmitting(false);
        if (isFull) {
          notify("Added to Priority Waitlist", `We'll WhatsApp ${phone} if a spot opens at ${selectedGame.venue}.`);
          closeBooking();
          return;
        }
        const created = bookMatchDemo({
          gameId: selectedGame.id,
          playerName: name.trim(),
          phone: phone.trim(),
          position,
          spots,
          promoCode: promo,
        });
        if (created) setConfirmedPass(created);
      }, 650);
      return;
    }

    // Live PostgreSQL + Razorpay flow
    setSubmitting(true);
    try {
      if (isFull) {
        setStatusNote("Locking waitlist priority...");
        const wlRes = await fetch("/api/waitlist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            gameId: selectedGame.id,
            playerName: name.trim(),
            phone: phone.trim(),
            preferredPos: position,
            spotsRequested: 1,
          }),
        });
        const wlData = (await wlRes.json()) as { ok?: boolean; error?: { message?: string } };
        if (!wlRes.ok || !wlData.ok) {
          setError(wlData.error?.message ?? "Could not join waitlist.");
          return;
        }
        notify("Priority Waitlist Joined", "We'll send a 20-min claim link via WhatsApp if a spot opens.");
        closeBooking();
        return;
      }

      if (payMethod === "turf" && !user) {
        setError("Verify your WhatsApp OTP first to reserve Pay at Turf.");
        openAuth();
        return;
      }

      setStatusNote("Reserving spot hold...");
      const holdRes = await fetch("/api/bookings/hold", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: attemptKey,
          gameId: selectedGame.id,
          contactName: name.trim(),
          contactPhone: phone.trim(),
          primaryPos: position,
          spots,
          payMethod,
          promoCode: promoUsable ? promo.trim() : promo.trim() && !promoValid ? promo.trim() : undefined,
          useWallet,
          slots: Array.from({ length: spots }, (_, idx) => ({
            name: idx === 0 ? name.trim() : `${name.trim().split(" ")[0]} +${idx}`,
            position,
          })),
        }),
      });

      const holdJson = (await holdRes.json()) as {
        ok?: boolean;
        booking?: {
          bookingId: string;
          ticketCode: string;
          status: string;
          totalInr: number;
          qrPayload?: string;
          razorpayOrderId?: string;
          razorpayKeyId?: string;
        };
        error?: { message?: string };
      };

      if (!holdRes.ok || !holdJson.ok || !holdJson.booking) {
        setError(holdJson.error?.message ?? "Could not reserve spot.");
        if (holdRes.status === 401) openAuth();
        return;
      }

      const b = holdJson.booking;

      if (b.status === "HOLD" && b.totalInr > 0) {
        if (!b.razorpayOrderId || !b.razorpayKeyId) {
          setError("Payment gateway key missing. Contact operations.");
          return;
        }
        setStatusNote("Complete payment in Razorpay window...");
        const rzpSuccess = await openRazorpayCheckoutModal({
          keyId: b.razorpayKeyId,
          orderId: b.razorpayOrderId,
          amountInr: b.totalInr,
          ticketCode: b.ticketCode,
          matchTitle: selectedGame.title,
          contactName: name.trim(),
          contactPhone: phone.trim(),
        });

        setStatusNote("Verifying payment & locking squad...");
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

      const pass: MatchPass = {
        id: b.bookingId,
        gameId: selectedGame.id,
        gameTitle: selectedGame.title,
        venue: selectedGame.venue,
        dateLabel: selectedGame.dateLabel,
        timeLabel: selectedGame.timeLabel,
        format: selectedGame.format,
        playerName: name.trim(),
        phone: phone.trim(),
        position,
        spots,
        totalPaid: b.totalInr,
        status: b.status === "RESERVED_TURF" ? "RESERVED_TURF" : "CONFIRMED",
        payMethod,
        promoApplied: promoUsable ? "TOPBINS50" : undefined,
        createdAt: new Date().toISOString(),
        ticketCode: b.ticketCode,
        qrPayload: b.qrPayload,
      };

      addServerPass(pass);
      setConfirmedPass(pass);
      setAttemptKey(crypto.randomUUID());
      notify("Match Pass Confirmed", `${spots} spot${spots > 1 ? "s" : ""} locked at ${selectedGame.venue}`);
      void refreshBootstrap();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Booking interrupted. Retry safely.");
    } finally {
      setSubmitting(false);
      setStatusNote("");
    }
  };

  const downloadICS = (pass: MatchPass) => {
    if (backendMode === "postgres") {
      window.location.href = `/api/passes/${encodeURIComponent(pass.ticketCode)}/ics`;
      notify("Downloading Calendar Invite", `${pass.ticketCode}.ics`);
      return;
    }
    const start = selectedGame.startsAtIso ? new Date(selectedGame.startsAtIso) : new Date(Date.now() + 3 * 3600_000);
    const end = new Date(start.getTime() + selectedGame.durationMins * 60_000);
    const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//WEFOOTBALLIN//MatchPass//EN",
      "BEGIN:VEVENT",
      `UID:${pass.ticketCode}@wefootballin.in`,
      `SUMMARY:WEFOOTBALLIN' - ${pass.gameTitle} (${pass.format})`,
      `LOCATION:${pass.venue}`,
      `DTSTART:${fmt(start)}`,
      `DTEND:${fmt(end)}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${pass.ticketCode}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Calendar Event Downloaded", `${pass.ticketCode}.ics saved.`);
  };

  return (
    <AnimatePresence>
      {isBookingOpen && (
        <div className="fixed inset-0 z-[115] flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeBooking}
            className="fixed inset-0 bg-pitch/80 backdrop-blur-md"
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="Match registration drawer"
            data-lenis-prevent
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.45, ease: ease.expo }}
            className="relative z-10 flex h-full w-full max-w-xl flex-col overflow-hidden border-l border-line bg-pitch shadow-2xl"
          >
            <div className="shrink-0 flex items-center justify-between border-b border-line bg-pitch/95 px-6 py-4 backdrop-blur-xl">
              <div>
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-volt">
                  {confirmedPass ? "Digital Match Pass" : isFull ? "Priority Waitlist" : "Instant Pitch Registration"}
                </span>
                <h2 className="font-display text-2xl uppercase tracking-wide text-chalk">
                  {selectedGame.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeBooking}
                aria-label="Close registration drawer"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-turf text-chalk transition-colors hover:border-volt hover:text-volt"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {confirmedPass ? (
              <div data-lenis-prevent className="flex min-h-0 flex-1 flex-col justify-between overflow-y-auto overscroll-contain p-6">
                <div className="space-y-6">
                  <div className="flex items-center gap-3 rounded-2xl border border-volt/35 bg-volt/10 p-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-volt text-pitch">
                      <Check className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="font-display text-xl uppercase text-chalk">You&apos;re on the teamsheet!</p>
                      <p className="text-xs text-mute">
                        Arrive 10 mins early for bibs &amp; balanced squad draft.
                      </p>
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-3xl border border-chalk/20 bg-turf shadow-2xl">
                    <div className="border-b border-dashed border-line p-6">
                      <div className="flex items-center justify-between">
                        <span className="font-display text-xl uppercase text-volt">WEFOOTBALLIN&apos; PASS</span>
                        <span className="rounded-full bg-pitch px-3 py-1 font-mono text-xs text-chalk">
                          {confirmedPass.format}
                        </span>
                      </div>

                      <h3 className="mt-4 font-display text-3xl uppercase text-chalk">{confirmedPass.gameTitle}</h3>
                      <p className="mt-1 flex items-center gap-1.5 text-sm text-mute">
                        <MapPin className="h-4 w-4 text-volt" /> {confirmedPass.venue}
                      </p>

                      <div className="mt-5 grid grid-cols-3 gap-3 rounded-2xl bg-pitch/80 p-3.5 font-mono text-xs">
                        <div>
                          <span className="block text-[10px] text-mute">PLAYER</span>
                          <strong className="text-chalk">{confirmedPass.playerName}</strong>
                        </div>
                        <div>
                          <span className="block text-[10px] text-mute">POSITION</span>
                          <strong className="text-volt">{confirmedPass.position}</strong>
                        </div>
                        <div>
                          <span className="block text-[10px] text-mute">KICKOFF</span>
                          <strong className="text-chalk">{confirmedPass.timeLabel}</strong>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 bg-pitch/70 p-6">
                      <div>
                        <span className="font-mono text-[10px] uppercase tracking-widest text-mute">
                          PASS CODE ({confirmedPass.spots} SLOT{confirmedPass.spots > 1 ? "S" : ""})
                        </span>
                        <p className="mt-1 font-mono text-xl font-bold tracking-wider text-volt">
                          {confirmedPass.ticketCode}
                        </p>
                        <p className="mt-1 font-mono text-xs text-mute">
                          {confirmedPass.status === "RESERVED_TURF"
                            ? `Pay ₹${confirmedPass.totalPaid} at turf`
                            : `Paid: ₹${confirmedPass.totalPaid}`}
                        </p>
                      </div>

                      <div className="rounded-xl bg-[#F2EEE3] p-1.5">
                        <PassQrCode
                          value={
                            confirmedPass.qrPayload ||
                            `${typeof window !== "undefined" ? window.location.origin : ""}/passes/${encodeURIComponent(confirmedPass.ticketCode)}`
                          }
                          size={84}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => downloadICS(confirmedPass)}
                      className="flex items-center justify-center gap-2 rounded-full border border-line bg-turf py-3 text-xs font-semibold text-chalk hover:border-volt hover:text-volt"
                    >
                      <CalendarPlus className="h-4 w-4 text-volt" /> Add to Calendar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/passes/${confirmedPass.ticketCode}`;
                        navigator.clipboard?.writeText(
                          `Join me at ${confirmedPass.gameTitle} (${confirmedPass.venue}, ${confirmedPass.dateLabel} ${confirmedPass.timeLabel}) — Pass ${confirmedPass.ticketCode} · ${url}`
                        );
                        notify("Invite Copied", "Send it to your WhatsApp group to fill remaining spots.");
                      }}
                      className="flex items-center justify-center gap-2 rounded-full border border-line bg-turf py-3 text-xs font-semibold text-chalk hover:border-volt hover:text-volt"
                    >
                      <Copy className="h-4 w-4 text-volt" /> Copy Squad Invite
                    </button>
                  </div>
                </div>

                <div className="mt-8 flex gap-3 border-t border-line pt-5">
                  <button
                    type="button"
                    onClick={openPasses}
                    className="flex-1 rounded-full bg-volt py-3.5 text-sm font-bold text-pitch hover:bg-chalk"
                  >
                    Open My Passes
                  </button>
                  <button
                    type="button"
                    onClick={closeBooking}
                    className="rounded-full border border-line px-6 py-3.5 text-sm text-mute hover:text-chalk"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleConfirm} className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div data-lenis-prevent className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-6">
                  <div className="rounded-2xl border border-line bg-turf/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-mute">
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 text-chalk hover:text-volt"
                      >
                        <MapPin className="h-3.5 w-3.5 text-volt" /> {selectedGame.venue}
                        <Navigation className="h-3 w-3 text-volt" />
                      </a>
                      <span className="flex items-center gap-1.5 font-mono text-volt">
                        <Clock className="h-3.5 w-3.5" /> {selectedGame.dateLabel} · {selectedGame.timeLabel}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-mute">{selectedGame.vibeNote}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-[11px] text-mute">
                      <span className="flex items-center gap-1 text-chalk">
                        <ShieldCheck className="h-3.5 w-3.5 text-volt" /> Host: {selectedGame.hostName}
                      </span>
                      <span>•</span>
                      <span>{selectedGame.surface}</span>
                      <span>•</span>
                      <span className="font-mono text-volt">
                        {isFull ? "FULL" : `${spotsLeft} spots left`}
                      </span>
                    </div>
                  </div>

                  <TacticalPitch roster={selectedGame.roster} selectedPos={position} onSelectPos={setPosition} />

                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="wf-name" className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mute">
                          Your Name *
                        </label>
                        <input
                          id="wf-name"
                          type="text"
                          required
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="e.g. Aarav Sharma"
                          className="h-11 w-full rounded-xl border border-line bg-turf px-3.5 text-sm text-chalk placeholder:text-mute/60 focus:border-volt focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="wf-phone" className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mute">
                          WhatsApp Number *
                        </label>
                        <input
                          id="wf-phone"
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+91 98XXX XXXXX"
                          className="h-11 w-full rounded-xl border border-line bg-turf px-3.5 text-sm text-chalk placeholder:text-mute/60 focus:border-volt focus:outline-none"
                        />
                      </div>
                    </div>

                    {!isFull && (
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <span className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mute">
                            <Users className="mr-1 inline h-3 w-3 text-volt" /> Spots to Book
                          </span>
                          <div className="flex h-11 items-center justify-between rounded-xl border border-line bg-turf px-2">
                            {[1, 2, 3].map((n) => {
                              const disabled = n > maxBookable;
                              return (
                                <button
                                  key={n}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => setSpots(n)}
                                  className={`flex-1 rounded-lg py-1.5 font-mono text-xs font-bold transition-colors ${
                                    spots === n
                                      ? "bg-volt text-pitch"
                                      : disabled
                                      ? "cursor-not-allowed text-mute/30"
                                      : "text-mute hover:text-chalk"
                                  }`}
                                >
                                  {n} {n === 1 ? "Solo" : `+${n - 1}`}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label htmlFor="wf-promo" className="mb-1.5 flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-mute">
                            <span>Promo Code</span>
                            {unlockedPromo && user && <span className="text-volt">TOPBINS50 Ready!</span>}
                            {unlockedPromo && !user && backendMode === "postgres" && (
                              <button
                                type="button"
                                onClick={openAuth}
                                className="text-volt underline underline-offset-2 hover:text-chalk"
                              >
                                Sign in to use -₹50
                              </button>
                            )}
                          </label>
                          <div className="relative">
                            <input
                              id="wf-promo"
                              type="text"
                              value={promo}
                              onChange={(e) => setPromo(e.target.value)}
                              placeholder="TOPBINS50"
                              className="h-11 w-full rounded-xl border border-line bg-turf pl-3.5 pr-16 font-mono text-xs uppercase text-chalk placeholder:text-mute/50 focus:border-volt focus:outline-none"
                            />
                            {promoUsable && (
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded bg-volt/15 px-2 py-0.5 font-mono text-[10px] font-bold text-volt">
                                -₹50
                              </span>
                            )}
                            {promoNeedsAuth && (
                              <button
                                type="button"
                                onClick={openAuth}
                                className="absolute right-2 top-1/2 -translate-y-1/2 rounded bg-flare/20 px-2 py-0.5 font-mono text-[10px] font-bold text-flare hover:bg-flare/30"
                              >
                                SIGN IN
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {walletBalanceInr > 0 && !isFull && (
                      <button
                        type="button"
                        onClick={() => setUseWallet((v) => !v)}
                        className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs ${
                          useWallet ? "border-volt bg-volt/10 text-chalk" : "border-line bg-turf text-mute"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Wallet className="h-4 w-4 text-volt" /> Apply Match Wallet Balance (₹{walletBalanceInr})
                        </span>
                        <span className="font-mono font-bold text-volt">
                          {useWallet ? `-₹${walletApplied}` : "TAP TO APPLY"}
                        </span>
                      </button>
                    )}

                    {!unlockedPromo && !isFull && (
                      <p className="flex items-center gap-1.5 rounded-xl border border-line/70 bg-turf/40 px-3 py-2 text-[11px] text-mute">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-volt" />
                        Pro tip: Score 4 goals in the Penalty Shootout section to unlock <strong className="text-chalk">TOPBINS50</strong> for ₹50 off!
                      </p>
                    )}

                    {!isFull && (
                      <div>
                        <span className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mute">
                          Checkout Method
                        </span>
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { id: "upi" as const, label: "UPI Instant", icon: Smartphone },
                            { id: "card" as const, label: "Card / Net", icon: CreditCard },
                            { id: "turf" as const, label: "Pay at Turf", icon: Banknote },
                          ].map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setPayMethod(m.id)}
                              className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 text-xs transition-all ${
                                payMethod === m.id
                                  ? "border-volt bg-volt/10 font-semibold text-volt"
                                  : "border-line bg-turf text-mute hover:text-chalk"
                              }`}
                            >
                              <m.icon className="h-4 w-4" />
                              <span>{m.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {error && <p className="rounded-xl border border-flare/40 bg-flare/10 px-3 py-2 text-xs font-medium text-flare">{error}</p>}
                </div>

                <div className="shrink-0 border-t border-line bg-pitch/95 px-6 py-4 backdrop-blur-xl">
                  {!isFull && (
                    <div className="mb-3 flex items-center justify-between text-sm">
                      <span className="text-mute">
                        {spots} × ₹{selectedGame.price}
                        {discount > 0 ? " − ₹50 promo" : ""}
                        {walletApplied > 0 ? ` − ₹${walletApplied} wallet` : ""}
                      </span>
                      <span className="font-mono text-2xl font-bold text-chalk">₹{total}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-full font-bold transition-all active:scale-[0.98] ${
                      isFull ? "bg-flare text-pitch hover:opacity-90" : "bg-volt text-pitch hover:bg-chalk"
                    }`}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>{statusNote || "Securing your slot..."}</span>
                      </>
                    ) : isFull ? (
                      <>
                        <span>Join Priority Waitlist</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    ) : (
                      <>
                        <span>Confirm &amp; Get Match Pass · ₹{total}</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                  <p className="mt-2 text-center text-[10px] text-mute">
                    By booking, you agree to the <Link href="/terms" className="underline hover:text-volt">Pitch Terms</Link> &amp;{" "}
                    <Link href="/refund-policy" className="underline hover:text-volt">6h Refund Policy</Link>.
                  </p>
                </div>
              </form>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
