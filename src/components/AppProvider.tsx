"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Sparkles, X, AlertCircle } from "lucide-react";
import {
  COMMUNITY_VOICES,
  GAMES,
  LEADERBOARD,
  TOURNAMENTS,
  type GameMatch,
  type LeaderboardEntry,
  type MatchPass,
  type Position,
  type TournamentItem,
} from "@/lib/data";
import { ease } from "@/lib/tokens";

export interface AppUser {
  id: string;
  fullName: string;
  phoneE164: string | null;
  phoneVerified: boolean;
  role: "player" | "host" | "ops_admin";
  bestPenaltyStreak: number;
}

export interface PlatformSettingsState {
  pitchWeather: { state: string; label: string; alertBanner?: string | null };
  season: { name: string; label: string };
  weather: { tempC: number; condition: string; surfaceLabel: string };
  totals: { gamesPerMonth: string; verifiedPlayers: string; floodlitTurfs: number; avgRating: string };
}

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone?: "volt" | "flare";
}

interface BookPayload {
  gameId: string;
  playerName: string;
  phone: string;
  position: Position;
  spots: number;
  promoCode?: string;
}

interface BootstrapResponse {
  ok: boolean;
  mode: "postgres" | "demo";
  games: GameMatch[];
  tournaments: TournamentItem[];
  leaderboard: LeaderboardEntry[];
  communityVoices: typeof COMMUNITY_VOICES;
  settings: PlatformSettingsState;
  user: AppUser | null;
  passes: MatchPass[];
  walletBalanceInr: number;
}

interface AppContextValue {
  backendMode: "postgres" | "demo";
  games: GameMatch[];
  tournaments: TournamentItem[];
  leaderboard: LeaderboardEntry[];
  communityVoices: typeof COMMUNITY_VOICES;
  platformSettings: PlatformSettingsState;
  user: AppUser | null;
  walletBalanceInr: number;
  passes: MatchPass[];
  selectedGame: GameMatch | null;
  isBookingOpen: boolean;
  isPassesOpen: boolean;
  isCmdOpen: boolean;
  isAuthOpen: boolean;
  unlockedPromo: boolean;
  openBooking: (gameId: string) => void;
  closeBooking: () => void;
  openPasses: () => void;
  closePasses: () => void;
  openAuth: () => void;
  closeAuth: () => void;
  setCmdOpen: React.Dispatch<React.SetStateAction<boolean>>;
  refreshBootstrap: () => Promise<void>;
  bookMatchDemo: (payload: BookPayload) => MatchPass | null;
  addServerPass: (pass: MatchPass) => void;
  cancelPass: (passIdOrCode: string) => Promise<void>;
  logout: () => Promise<void>;
  unlockPromo: () => void;
  notify: (title: string, description?: string, tone?: "volt" | "flare") => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const PASSES_KEY = "wf_passes_v1";
const PROMO_KEY = "wf_promo_topbins50";

const DEFAULT_SETTINGS: PlatformSettingsState = {
  pitchWeather: { state: "dry", label: "All Pitches Dry", alertBanner: null },
  season: { name: "Season 04", label: "SEASON 04 LIVE · DELHI NCR" },
  weather: { tempC: 21, condition: "CLEAR NIGHT", surfaceLabel: "FIFA PRO TURF" },
  totals: { gamesPerMonth: "120+", verifiedPlayers: "2,400+", floodlitTurfs: 18, avgRating: "4.9" },
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [backendMode, setBackendMode] = useState<"postgres" | "demo">("demo");
  const [games, setGames] = useState<GameMatch[]>(GAMES);
  const [tournaments, setTournaments] = useState<TournamentItem[]>(TOURNAMENTS);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(LEADERBOARD);
  const [communityVoices, setCommunityVoices] = useState(COMMUNITY_VOICES);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettingsState>(DEFAULT_SETTINGS);
  const [user, setUser] = useState<AppUser | null>(null);
  const [walletBalanceInr, setWalletBalanceInr] = useState(0);
  const [passes, setPasses] = useState<MatchPass[]>([]);

  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [isPassesOpen, setIsPassesOpen] = useState(false);
  const [isCmdOpen, setIsCmdOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [unlockedPromo, setUnlockedPromo] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const mergeLocalGuestPasses = useCallback((serverPasses: MatchPass[], isSignedIn: boolean) => {
    try {
      const saved = localStorage.getItem(PASSES_KEY);
      if (!saved) {
        setPasses(serverPasses);
        return;
      }
      const parsed = JSON.parse(saved) as MatchPass[];
      if (isSignedIn) {
        const codes = new Set(serverPasses.map((p) => p.ticketCode));
        const unmerged = parsed.filter((p) => !codes.has(p.ticketCode));
        setPasses([...serverPasses, ...unmerged]);
      } else {
        setPasses(parsed);
      }
    } catch {
      setPasses(serverPasses);
    }
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as BootstrapResponse;
      if (!data.ok) return;

      setBackendMode(data.mode);
      if (data.games?.length) setGames(data.games);
      if (data.tournaments?.length) setTournaments(data.tournaments);
      if (data.leaderboard?.length) setLeaderboard(data.leaderboard);
      if (data.communityVoices?.length) setCommunityVoices(data.communityVoices);
      if (data.settings) setPlatformSettings(data.settings);
      setUser(data.user ?? null);
      setWalletBalanceInr(data.walletBalanceInr ?? 0);
      mergeLocalGuestPasses(data.passes ?? [], Boolean(data.user));
    } catch {
      // Keep fallback data on transient offline state
    }
  }, [mergeLocalGuestPasses]);

  useEffect(() => {
    void refreshBootstrap();
    try {
      if (localStorage.getItem(PROMO_KEY) === "1") {
        setUnlockedPromo(true);
      }
    } catch {
      // ignore
    }
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void refreshBootstrap();
    }, 30_000);
    return () => clearInterval(interval);
  }, [refreshBootstrap]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsCmdOpen((v) => !v);
      }
      if (e.key === "Escape") {
        setIsCmdOpen(false);
        setIsAuthOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const notify = useCallback((title: string, description?: string, tone: "volt" | "flare" = "volt") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, title, description, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4800);
  }, []);

  const unlockPromo = useCallback(() => {
    setUnlockedPromo((already) => {
      if (!already) {
        try {
          localStorage.setItem(PROMO_KEY, "1");
        } catch {
          // ignore
        }
        notify("Reward Unlocked: TOPBINS50", "₹50 off available on your next match booking.");
      }
      return true;
    });
  }, [notify]);

  const openBooking = useCallback((gameId: string) => {
    setIsPassesOpen(false);
    setIsCmdOpen(false);
    setIsAuthOpen(false);
    setSelectedGameId(gameId);
  }, []);

  const closeBooking = useCallback(() => setSelectedGameId(null), []);

  const openPasses = useCallback(() => {
    setSelectedGameId(null);
    setIsCmdOpen(false);
    setIsAuthOpen(false);
    setIsPassesOpen(true);
  }, []);

  const closePasses = useCallback(() => setIsPassesOpen(false), []);
  const openAuth = useCallback(() => setIsAuthOpen(true), []);
  const closeAuth = useCallback(() => setIsAuthOpen(false), []);

  const addServerPass = useCallback((pass: MatchPass) => {
    setPasses((prev) => {
      const next = [pass, ...prev.filter((p) => p.ticketCode !== pass.ticketCode)];
      try {
        localStorage.setItem(PASSES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const bookMatchDemo = useCallback(
    ({ gameId, playerName, phone, position, spots, promoCode }: BookPayload): MatchPass | null => {
      const target = games.find((g) => g.id === gameId);
      if (!target) return null;
      const discount = promoCode?.trim().toUpperCase() === "TOPBINS50" ? 50 : 0;
      const totalPaid = Math.max(0, target.price * spots - discount);
      const ticketCode = `WF-${Math.random().toString(36).substring(2, 6).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

      const pass: MatchPass = {
        id: `${Date.now()}`,
        gameId: target.id,
        gameTitle: target.title,
        venue: target.venue,
        dateLabel: target.dateLabel,
        timeLabel: target.timeLabel,
        format: target.format,
        playerName,
        phone,
        position,
        spots,
        totalPaid,
        promoApplied: discount > 0 ? "TOPBINS50" : undefined,
        createdAt: new Date().toISOString(),
        ticketCode,
      };

      addServerPass(pass);
      notify("Match Pass Confirmed", `${spots} spot${spots > 1 ? "s" : ""} locked for ${target.venue}`);
      return pass;
    },
    [addServerPass, games, notify]
  );

  const cancelPass = useCallback(
    async (passIdOrCode: string) => {
      const target = passes.find((p) => p.id === passIdOrCode || p.ticketCode === passIdOrCode);
      if (!target) return;

      if (backendMode === "postgres" && user) {
        const res = await fetch(`/api/passes/${encodeURIComponent(target.ticketCode)}/cancel`, {
          method: "POST",
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          refundInr?: number;
          waitlistNotified?: boolean;
          error?: { message?: string };
        };
        if (!res.ok || !body.ok) {
          notify("Could not release pass", body.error?.message ?? "Please verify WhatsApp ownership first.", "flare");
          return;
        }
        setPasses((prev) => {
          const next = prev.filter((p) => p.ticketCode !== target.ticketCode);
          try {
            localStorage.setItem(PASSES_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });
        notify(
          "Spot Released",
          body.refundInr && body.refundInr > 0
            ? `₹${body.refundInr} refund queued automatically via Razorpay.`
            : `Spot at ${target.venue} returned to pitch pool.`,
          "volt"
        );
        await refreshBootstrap();
        return;
      }

      if (backendMode === "postgres" && !user) {
        notify("Sign in required", "Verify your WhatsApp number to cancel and trigger automatic refunds.", "flare");
        openAuth();
        return;
      }

      setPasses((prev) => {
        const next = prev.filter((p) => p.id !== target.id);
        try {
          localStorage.setItem(PASSES_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      notify("Pass Released", `Your spot at ${target.venue} was released.`, "flare");
    },
    [backendMode, notify, openAuth, passes, refreshBootstrap, user]
  );

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    setWalletBalanceInr(0);
    await refreshBootstrap();
    notify("Signed out", "Your browser session has been cleared.");
  }, [notify, refreshBootstrap]);

  const selectedGame = games.find((g) => g.id === selectedGameId) ?? null;

  return (
    <AppContext.Provider
      value={{
        backendMode,
        games,
        tournaments,
        leaderboard,
        communityVoices,
        platformSettings,
        user,
        walletBalanceInr,
        passes,
        selectedGame,
        isBookingOpen: Boolean(selectedGame),
        isPassesOpen,
        isCmdOpen,
        isAuthOpen,
        unlockedPromo,
        openBooking,
        closeBooking,
        openPasses,
        closePasses,
        openAuth,
        closeAuth,
        setCmdOpen: setIsCmdOpen,
        refreshBootstrap,
        bookMatchDemo,
        addServerPass,
        cancelPass,
        logout,
        unlockPromo,
        notify,
      }}
    >
      {children}

      {/* Floating Stadium Toast Stack */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-5 right-5 z-[140] flex w-full max-w-sm flex-col gap-2.5 px-4 sm:px-0"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.35, ease: ease.expo }}
              className={`pointer-events-auto flex items-start gap-3 rounded-2xl border p-4 shadow-2xl backdrop-blur-xl ${
                t.tone === "flare"
                  ? "border-flare/40 bg-pitch/95 text-chalk"
                  : "border-volt/35 bg-pitch/95 text-chalk"
              }`}
            >
              <div
                className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                  t.tone === "flare" ? "bg-flare/15 text-flare" : "bg-volt/15 text-volt"
                }`}
              >
                {t.tone === "flare" ? (
                  <AlertCircle className="h-4 w-4" />
                ) : t.title.includes("Reward") ? (
                  <Sparkles className="h-4 w-4" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-tight text-chalk">{t.title}</p>
                {t.description && <p className="mt-1 text-xs leading-relaxed text-mute">{t.description}</p>}
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                className="rounded-lg p-1 text-mute transition-colors hover:bg-turf hover:text-chalk"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
