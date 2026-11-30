"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, Smartphone, ShieldCheck, Loader2, ArrowRight } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { ease } from "@/lib/tokens";

export function AuthModal() {
  const { isAuthOpen, closeAuth, refreshBootstrap, notify } = useApp();
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phone, setPhone] = useState("");
  const [fullName, setFullName] = useState("");
  const [code, setCode] = useState("");
  const [mockHint, setMockHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const reset = () => {
    setStep("phone");
    setCode("");
    setError("");
    setMockHint(null);
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        mockOtpPreview?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        setError(data.error?.message ?? "Could not send verification code.");
        return;
      }
      setMockHint(data.mockOtpPreview ?? null);
      setStep("otp");
    } catch {
      setError("Network error requesting verification code.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const bestStreak = Number(localStorage.getItem("wf_penalty_best") || "0");
      let penaltySessionToken: string | undefined;
      let penaltyGoals: number | undefined;
      try {
        const rawPen = localStorage.getItem("wf_penalty_session");
        if (rawPen) {
          const parsed = JSON.parse(rawPen) as { token?: string; goals?: number };
          penaltySessionToken = parsed.token;
          penaltyGoals = parsed.goals;
        }
      } catch {
        // ignore
      }
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone,
          code,
          fullName: fullName.trim() || undefined,
          bestPenaltyStreak: Number.isFinite(bestStreak) ? bestStreak : 0,
          penaltySessionToken,
          penaltyGoals,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        setError(data.error?.message ?? "Invalid OTP code.");
        return;
      }
      await refreshBootstrap();
      notify("WhatsApp Verified", "Passes wallet, Pay-at-Turf, and TOPBINS50 rewards unlocked.");
      reset();
      closeAuth();
    } catch {
      setError("Network error verifying code.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {isAuthOpen && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              reset();
              closeAuth();
            }}
            className="fixed inset-0 bg-pitch/85 backdrop-blur-md"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="WhatsApp player sign in"
            data-lenis-prevent
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.3, ease: ease.expo }}
            className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-chalk/20 bg-turf p-6 shadow-2xl overscroll-contain"
          >
            <div className="flex items-center justify-between border-b border-line pb-4">
              <div>
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-volt">Player Verification</span>
                <h2 className="font-display text-2xl uppercase text-chalk">WhatsApp Sign In</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  reset();
                  closeAuth();
                }}
                aria-label="Close sign in dialog"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-pitch text-chalk hover:border-volt"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {step === "phone" ? (
              <form onSubmit={handleRequestOtp} className="mt-5 space-y-4">
                <p className="text-xs leading-relaxed text-mute">
                  Required to sync Passes across devices, book Pay-at-Turf slots, or claim Penalty Box promo codes.
                </p>

                <div>
                  <label htmlFor="auth-name" className="mb-1.5 block font-mono text-[11px] uppercase text-mute">
                    Your Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk focus:border-volt focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="auth-phone" className="mb-1.5 block font-mono text-[11px] uppercase text-mute">
                    WhatsApp Number *
                  </label>
                  <div className="relative">
                    <Smartphone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-volt" />
                    <input
                      id="auth-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98XXX XXXXX"
                      className="h-11 w-full rounded-xl border border-line bg-pitch pl-10 pr-4 text-sm text-chalk focus:border-volt focus:outline-none"
                    />
                  </div>
                </div>

                {error && <p className="text-xs font-medium text-flare">{error}</p>}

                <button
                  type="submit"
                  disabled={loading}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-volt text-xs font-bold uppercase tracking-wider text-pitch hover:bg-chalk disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <>Send 6-Digit Code <ArrowRight className="h-4 w-4" /></>}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="mt-5 space-y-4">
                <div className="flex items-center gap-2 rounded-2xl border border-volt/30 bg-volt/10 p-3 text-xs text-chalk">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-volt" />
                  <span>Code sent to <strong>{phone}</strong></span>
                </div>

                {mockHint && (
                  <div className="rounded-xl border border-volt/40 bg-pitch p-3 font-mono text-xs text-volt">
                    WhatsApp Preview Mode Active — Test OTP: <strong className="tracking-widest">{mockHint}</strong>
                  </div>
                )}

                <div>
                  <label htmlFor="auth-otp" className="mb-1.5 block font-mono text-[11px] uppercase text-mute">
                    Enter 6-Digit OTP *
                  </label>
                  <input
                    id="auth-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="123456"
                    className="h-12 w-full rounded-xl border border-line bg-pitch px-4 text-center font-mono text-xl tracking-[0.4em] text-volt focus:border-volt focus:outline-none"
                  />
                </div>

                {error && <p className="text-xs font-medium text-flare">{error}</p>}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep("phone")}
                    className="h-11 rounded-full border border-line px-4 text-xs text-mute hover:text-chalk"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-volt text-xs font-bold uppercase tracking-wider text-pitch hover:bg-chalk disabled:opacity-60"
                  >
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify & Sign In"}
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
