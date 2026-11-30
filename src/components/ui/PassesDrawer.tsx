"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, Ticket, MapPin, Calendar, Trash2, ArrowRight, QrCode, CalendarPlus, ShieldCheck } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { PassQrCode } from "@/components/ui/PassQrCode";
import { ease } from "@/lib/tokens";

export function PassesDrawer() {
  const { isPassesOpen, closePasses, passes, cancelPass, user, openAuth, logout } = useApp();
  const [confirmReleaseCode, setConfirmReleaseCode] = useState<string | null>(null);
  const [expandedQrCode, setExpandedQrCode] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isPassesOpen) closePasses();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isPassesOpen, closePasses]);

  return (
    <AnimatePresence>
      {isPassesOpen && (
        <div className="fixed inset-0 z-[115] flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closePasses}
            className="fixed inset-0 bg-pitch/80 backdrop-blur-md"
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="My match passes"
            data-lenis-prevent
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.45, ease: ease.expo }}
            className="relative z-10 flex h-full w-full max-w-md flex-col overflow-hidden border-l border-line bg-pitch shadow-2xl"
          >
            <div className="shrink-0 flex items-center justify-between border-b border-line bg-pitch/95 px-6 py-4 backdrop-blur-xl">
              <div>
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-volt">
                  Player Wallet
                </span>
                <h2 className="font-display text-2xl uppercase text-chalk">
                  My Match Passes ({passes.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={closePasses}
                aria-label="Close passes drawer"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-turf text-chalk hover:border-volt"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div data-lenis-prevent className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-6">
              {!user ? (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-volt/30 bg-volt/10 p-3.5 text-xs">
                  <span className="text-chalk">Verify WhatsApp to sync passes &amp; trigger instant refunds.</span>
                  <button
                    type="button"
                    onClick={openAuth}
                    className="shrink-0 rounded-full bg-volt px-3 py-1.5 font-bold text-pitch"
                  >
                    Sign In
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-2xl border border-line bg-turf/60 px-4 py-2.5 text-xs">
                  <span className="flex items-center gap-1.5 text-chalk">
                    <ShieldCheck className="h-4 w-4 text-volt" /> {user.fullName} ({user.phoneE164})
                  </span>
                  <button type="button" onClick={logout} className="font-mono text-[11px] text-mute hover:text-flare">
                    Logout
                  </button>
                </div>
              )}

              {passes.length === 0 ? (
                <div className="flex flex-col items-center rounded-3xl border border-dashed border-line bg-turf/40 p-10 text-center">
                  <Ticket className="h-10 w-10 text-volt opacity-70" />
                  <h3 className="mt-4 font-display text-2xl uppercase text-chalk">No Active Passes Yet</h3>
                  <p className="mt-2 text-xs leading-relaxed text-mute">
                    Book a pickup game in Delhi NCR and your QR stadium pass will appear right here.
                  </p>
                  <a
                    href="#games"
                    onClick={closePasses}
                    className="mt-6 inline-flex items-center gap-1.5 rounded-full bg-volt px-5 py-2.5 text-xs font-bold uppercase text-pitch"
                  >
                    Browse Matches <ArrowRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              ) : (
                passes.map((pass) => {
                  const isQrOpen = expandedQrCode === pass.ticketCode;
                  const isConfirming = confirmReleaseCode === pass.ticketCode;
                  return (
                    <div
                      key={pass.id}
                      className="overflow-hidden rounded-2xl border border-chalk/15 bg-turf shadow-lg"
                    >
                      <div className="border-b border-dashed border-line p-4">
                        <div className="flex items-center justify-between">
                          <Link href={`/passes/${pass.ticketCode}`} className="font-mono text-xs font-bold text-volt hover:underline">
                            {pass.ticketCode}
                          </Link>
                          <span className="rounded-full bg-pitch px-2.5 py-0.5 font-mono text-[10px] text-chalk">
                            {pass.format} · {pass.position}
                          </span>
                        </div>
                        <h3 className="mt-2 font-display text-xl uppercase text-chalk">{pass.gameTitle}</h3>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-mute">
                          <MapPin className="h-3.5 w-3.5 text-volt" /> {pass.venue}
                        </p>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-mute">
                          <Calendar className="h-3.5 w-3.5 text-volt" /> {pass.dateLabel} · {pass.timeLabel}
                        </p>

                        {isQrOpen && (
                          <div className="mt-3 flex flex-col items-center rounded-xl bg-pitch p-3">
                            <div className="rounded-lg bg-[#F2EEE3] p-1.5">
                              <PassQrCode
                                value={
                                  pass.qrPayload ||
                                  `${typeof window !== "undefined" ? window.location.origin : ""}/passes/${encodeURIComponent(pass.ticketCode)}`
                                }
                                size={132}
                              />
                            </div>
                            <a
                              href={`/api/passes/${encodeURIComponent(pass.ticketCode)}/ics`}
                              className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] text-volt hover:underline"
                            >
                              <CalendarPlus className="h-3.5 w-3.5" /> Download .ics Calendar
                            </a>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 bg-pitch/60 px-4 py-3 text-xs">
                        <span className="font-mono text-mute">
                          {pass.playerName} · {pass.spots} slot{pass.spots > 1 ? "s" : ""} · ₹{pass.totalPaid}
                        </span>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setExpandedQrCode(isQrOpen ? null : pass.ticketCode)}
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-volt hover:underline"
                          >
                            <QrCode className="h-3.5 w-3.5" /> {isQrOpen ? "Hide QR" : "QR"}
                          </button>

                          {isConfirming ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  setConfirmReleaseCode(null);
                                  await cancelPass(pass.ticketCode);
                                }}
                                className="rounded-full bg-flare px-2.5 py-0.5 text-[11px] font-bold text-pitch"
                              >
                                Confirm Release
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmReleaseCode(null)}
                                className="text-[11px] text-mute hover:text-chalk"
                              >
                                Keep
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmReleaseCode(pass.ticketCode)}
                              className="inline-flex items-center gap-1 text-flare hover:underline"
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Release
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
