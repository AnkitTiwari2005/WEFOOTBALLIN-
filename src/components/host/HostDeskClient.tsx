"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CloudOff,
  Loader2,
  Phone,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Trophy,
  Users,
  Wifi,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AuthModal } from "@/components/ui/AuthModal";

export interface HostBookingRow {
  bookingId: string;
  ticketCode: string;
  userId: string | null;
  contactName: string;
  contactPhone: string;
  primaryPos: string;
  spots: number;
  payMethod: string;
  status: string;
  totalInr: number;
  turfCollectedInr: number;
  turfCollectedMode: string | null;
  checkedInAt: string | null;
  teams: string[];
}

export interface HostGameRow {
  id: string;
  title: string;
  format: string;
  skill: string;
  dateLabel: string;
  timeLabel: string;
  durationMins: number;
  priceInr: number;
  capacity: number;
  status: string;
  hostDisplayName: string;
  weatherNote: string | null;
  venueName: string;
  neighborhood: string;
  zone: string;
  bookings: HostBookingRow[];
}

interface OfflineCheckinItem {
  id: string;
  ticketCode: string;
  gameId: string;
  qrSig?: string;
  collectedInr: number;
  collectedMode?: "cash" | "upi_qr";
  playerName?: string;
  queuedAt: string;
}

const OFFLINE_QUEUE_KEY = "wf_host_offline_checkins";
const CACHE_KEY = "wf_host_games_cache";

function parseQrOrCode(raw: string): { code: string; gameId?: string; sig?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { code: "" };
  try {
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.includes("code=")) {
      const url = new URL(trimmed.startsWith("http") ? trimmed : `https://wefootballin.in${trimmed.startsWith("/") ? "" : "/?"}${trimmed}`);
      const code = (url.searchParams.get("code") ?? "").trim().toUpperCase();
      const gameId = (url.searchParams.get("g") ?? "").trim() || undefined;
      const sig = (url.searchParams.get("s") ?? "").trim() || undefined;
      if (code) return { code, gameId, sig };
    }
  } catch {
    // Fallback to raw code
  }
  return { code: trimmed.toUpperCase() };
}

export function HostDeskClient({
  initialCode,
  initialGameId,
  initialSig,
}: {
  initialCode?: string;
  initialGameId?: string;
  initialSig?: string;
}) {
  const { user, openAuth, notify } = useApp();
  const [games, setGames] = useState<HostGameRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState("");
  const [selectedGameId, setSelectedGameId] = useState(initialGameId ?? "");
  const [activeTab, setActiveTab] = useState<"gate" | "results">("gate");
  const [scanInput, setScanInput] = useState(() => {
    if (initialCode && initialGameId && initialSig) {
      return `/verify?code=${encodeURIComponent(initialCode)}&g=${encodeURIComponent(initialGameId)}&s=${encodeURIComponent(initialSig)}`;
    }
    return initialCode ?? "";
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [collectModeByBooking, setCollectModeByBooking] = useState<Record<string, "upi_qr" | "cash">>({});
  const [busyBooking, setBusyBooking] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null);
  const [offlineQueue, setOfflineQueue] = useState<OfflineCheckinItem[]>([]);
  const [isOnline, setIsOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // Camera barcode scanner state
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Post-match stats state
  const [statsMap, setStatsMap] = useState<
    Record<string, { goals: number; cleanSheet: boolean; rating: string; isMvp: boolean }>
  >({});
  const [noShowMap, setNoShowMap] = useState<Record<string, boolean>>({});
  const [submittingResults, setSubmittingResults] = useState(false);

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    try {
      const savedQ = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (savedQ) setOfflineQueue(JSON.parse(savedQ) as OfflineCheckinItem[]);
    } catch {
      // Ignore corrupt cache
    }

    const onUp = () => setIsOnline(true);
    const onDown = () => setIsOnline(false);
    window.addEventListener("online", onUp);
    window.addEventListener("offline", onDown);
    return () => {
      window.removeEventListener("online", onUp);
      window.removeEventListener("offline", onDown);
    };
  }, []);

  const persistQueue = useCallback((next: OfflineCheckinItem[]) => {
    setOfflineQueue(next);
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const loadGames = useCallback(async () => {
    setLoading(true);
    setAccessError("");
    try {
      const res = await fetch("/api/host/games", { cache: "no-store" });
      const json = (await res.json()) as {
        ok?: boolean;
        games?: HostGameRow[];
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.games) {
        setAccessError(json.error?.message ?? "Host authorization required.");
        setGames([]);
        return;
      }
      setGames(json.games);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(json.games));
      } catch {
        // Ignore
      }
      setSelectedGameId((prev) => {
        if (prev && json.games!.some((g) => g.id === prev)) return prev;
        return json.games![0]?.id ?? "";
      });
    } catch {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as HostGameRow[];
          setGames(parsed);
          if (parsed.length > 0 && !selectedGameId) setSelectedGameId(parsed[0].id);
          setBanner({ kind: "warn", text: "Loaded offline cached matchday roster. Check-ins will queue locally." });
          return;
        }
      } catch {
        // Ignore
      }
      setAccessError("Unable to load host games right now.");
    } finally {
      setLoading(false);
    }
  }, [selectedGameId]);

  useEffect(() => {
    void loadGames();
  }, [user?.id, user?.role]); // Reload immediately when user logs in via AuthModal

  const selectedGame = useMemo(
    () => games.find((g) => g.id === selectedGameId) ?? games[0] ?? null,
    [games, selectedGameId]
  );

  // Stop camera cleanup
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const executeCheckin = useCallback(
    async (payload: {
      ticketCode: string;
      gameId: string;
      qrSig?: string;
      collectedInr: number;
      collectedMode?: "cash" | "upi_qr";
      playerName?: string;
    }) => {
      setBanner(null);
      setBusyBooking(payload.ticketCode);
      try {
        if (!navigator.onLine) {
          throw new TypeError("Offline");
        }
        const res = await fetch("/api/host/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ticketCode: payload.ticketCode,
            gameId: payload.gameId,
            qrSig: payload.qrSig,
            collectedInr: payload.collectedInr,
            collectedMode: payload.collectedMode,
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          checkin?: { outcome?: string; playerName?: string; spots?: number };
          error?: { message?: string };
        };
        if (!res.ok || !json.ok || !json.checkin) {
          setBanner({ kind: "err", text: json.error?.message ?? `Check-in failed for ${payload.ticketCode}.` });
          return false;
        }
        const nameLabel = json.checkin.playerName ?? payload.playerName ?? payload.ticketCode;
        const msg =
          json.checkin.outcome === "ALREADY_CHECKED_IN"
            ? `${nameLabel} (${payload.ticketCode}) was already checked in.`
            : `${nameLabel} (${payload.ticketCode}) checked in! ${json.checkin.spots ?? 1} spot(s) verified.`;
        setBanner({ kind: "ok", text: msg });
        notify("Gate Check-In", msg);
        await loadGames();
        return true;
      } catch (err) {
        if (err instanceof TypeError || !navigator.onLine) {
          const item: OfflineCheckinItem = {
            id: crypto.randomUUID(),
            ticketCode: payload.ticketCode,
            gameId: payload.gameId,
            qrSig: payload.qrSig,
            collectedInr: payload.collectedInr,
            collectedMode: payload.collectedMode,
            playerName: payload.playerName,
            queuedAt: new Date().toISOString(),
          };
          const next = [...offlineQueue.filter((q) => q.ticketCode !== payload.ticketCode), item];
          persistQueue(next);
          setBanner({
            kind: "warn",
            text: `No internet at turf — ${payload.ticketCode} queued offline (${next.length} pending sync).`,
          });
          return true;
        }
        setBanner({ kind: "err", text: "Unexpected error during check-in." });
        return false;
      } finally {
        setBusyBooking(null);
      }
    },
    [loadGames, notify, offlineQueue, persistQueue]
  );

  const syncOfflineQueue = useCallback(async () => {
    if (offlineQueue.length === 0 || syncing || !navigator.onLine) return;
    setSyncing(true);
    const remaining: OfflineCheckinItem[] = [];
    let synced = 0;

    for (const item of offlineQueue) {
      try {
        const res = await fetch("/api/host/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ticketCode: item.ticketCode,
            gameId: item.gameId,
            qrSig: item.qrSig,
            collectedInr: item.collectedInr,
            collectedMode: item.collectedMode,
          }),
        });
        if (res.ok) {
          synced++;
        } else {
          remaining.push(item);
        }
      } catch {
        remaining.push(item);
      }
    }

    persistQueue(remaining);
    setSyncing(false);
    if (synced > 0) {
      setBanner({
        kind: "ok",
        text: `Synced ${synced} offline gate check-in${synced > 1 ? "s" : ""}${remaining.length ? ` (${remaining.length} failed)` : ""}.`,
      });
      await loadGames();
    }
  }, [loadGames, offlineQueue, persistQueue, syncing]);

  useEffect(() => {
    if (isOnline && offlineQueue.length > 0) {
      void syncOfflineQueue();
    }
  }, [isOnline]);

  const handleScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGame) return;
    const parsed = parseQrOrCode(scanInput);
    if (!parsed.code) {
      setBanner({ kind: "err", text: "Enter or scan a ticket code (e.g. WF-ABCD-1234) or QR URL." });
      return;
    }
    const targetGameId = parsed.gameId ?? selectedGame.id;
    const gameRef = games.find((g) => g.id === targetGameId) ?? selectedGame;
    const bookingMatch = gameRef.bookings.find((b) => b.ticketCode === parsed.code);

    const collectedInr = bookingMatch?.status === "RESERVED_TURF" ? bookingMatch.totalInr : 0;
    const collectedMode =
      bookingMatch?.status === "RESERVED_TURF"
        ? collectModeByBooking[bookingMatch.bookingId] ?? "upi_qr"
        : undefined;

    const ok = await executeCheckin({
      ticketCode: parsed.code,
      gameId: targetGameId,
      qrSig: parsed.sig,
      collectedInr,
      collectedMode,
      playerName: bookingMatch?.contactName,
    });
    if (ok) setScanInput("");
  };

  const startCameraScanner = async () => {
    if (!selectedGame) return;
    const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts?: { formats: string[] }) => { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
    if (!DetectorCtor || !navigator.mediaDevices?.getUserMedia) {
      setBanner({
        kind: "warn",
        text: "Camera QR auto-detect is not supported in this browser. Paste QR/code or tap Check In on the player card below.",
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);

      const detector = new DetectorCtor({ formats: ["qr_code"] });
      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          if (videoRef.current.readyState >= 2) {
            const codes = await detector.detect(videoRef.current);
            if (codes[0]?.rawValue) {
              setScanInput(codes[0].rawValue);
              stopCamera();
              setBanner({ kind: "ok", text: "QR captured! Confirm check-in below." });
              return;
            }
          }
        } catch {
          // Keep scanning frames
        }
        if (streamRef.current) requestAnimationFrame(() => void tick());
      };
      requestAnimationFrame(() => void tick());
    } catch {
      stopCamera();
      setBanner({ kind: "err", text: "Camera permission denied. Use manual pass code entry or 1-tap player roster below." });
    }
  };

  const filteredBookings = useMemo(() => {
    if (!selectedGame) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return selectedGame.bookings;
    return selectedGame.bookings.filter(
      (b) =>
        b.contactName.toLowerCase().includes(q) ||
        b.ticketCode.toLowerCase().includes(q) ||
        b.contactPhone.toLowerCase().includes(q)
    );
  }, [selectedGame, searchQuery]);

  const checkedInCount = useMemo(
    () =>
      (selectedGame?.bookings ?? [])
        .filter((b) => b.status === "CHECKED_IN" || offlineQueue.some((q) => q.ticketCode === b.ticketCode))
        .reduce((acc, b) => acc + b.spots, 0),
    [selectedGame, offlineQueue]
  );

  const turfCollectedTotal = useMemo(
    () =>
      (selectedGame?.bookings ?? [])
        .filter((b) => b.payMethod === "turf" && b.status === "CHECKED_IN")
        .reduce((acc, b) => acc + (b.turfCollectedInr || b.totalInr), 0),
    [selectedGame]
  );

  const handleSubmitResults = async () => {
    if (!selectedGame) return;
    setSubmittingResults(true);
    setBanner(null);
    try {
      const playerStats = selectedGame.bookings
        .filter((b) => b.userId && (b.status === "CHECKED_IN" || b.status === "CONFIRMED"))
        .map((b) => {
          const entry = statsMap[b.userId!];
          return {
            playerId: b.userId!,
            goals: entry?.goals ?? 0,
            cleanSheet: entry?.cleanSheet ?? false,
            rating: entry?.rating ? Number(entry.rating) : undefined,
            isMvp: entry?.isMvp ?? false,
          };
        });

      const markNoShowBookingIds = Object.entries(noShowMap)
        .filter(([, flagged]) => flagged)
        .map(([bookingId]) => bookingId);

      const res = await fetch("/api/host/results", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gameId: selectedGame.id,
          playerStats,
          markNoShowBookingIds,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setBanner({ kind: "err", text: json.error?.message ?? "Failed to submit full-time match results." });
        return;
      }
      setBanner({ kind: "ok", text: "Match completed! Stats, MVPs, and no-show strikes saved to leaderboard." });
      await loadGames();
    } catch {
      setBanner({ kind: "err", text: "Network error submitting match results." });
    } finally {
      setSubmittingResults(false);
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-12 text-chalk sm:px-6">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/"
            className="mb-3 inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-mute hover:text-volt"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
          </Link>
          <h1 className="font-display text-4xl uppercase tracking-tight text-chalk sm:text-5xl">
            Host Gate <span className="text-volt">Check-In Desk</span>
          </h1>
          <p className="mt-1 text-sm text-mute">
            Verify pass QRs, collect Pay-at-Turf fees, handle offline rooftop check-ins, and file FT match stats.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] uppercase ${
              isOnline ? "border-volt/40 bg-volt/10 text-volt" : "border-amber-400/50 bg-amber-500/15 text-amber-300"
            }`}
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
            {isOnline ? "Online" : "Offline Mode"}
          </span>

          {offlineQueue.length > 0 && (
            <button
              type="button"
              disabled={!isOnline || syncing}
              onClick={syncOfflineQueue}
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase text-pitch disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              Sync Queue ({offlineQueue.length})
            </button>
          )}

          {user ? (
            <span className="rounded-full border border-line bg-turf px-3.5 py-1.5 font-mono text-[11px] uppercase text-chalk">
              {user.fullName} · <strong className="text-volt">{user.role}</strong>
            </span>
          ) : (
            <button
              type="button"
              onClick={openAuth}
              className="rounded-full bg-volt px-4 py-2 font-mono text-xs font-bold uppercase text-pitch hover:bg-chalk"
            >
              Host Sign In
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-3xl border border-line bg-turf py-20 font-mono text-sm text-mute">
          <Loader2 className="h-5 w-5 animate-spin text-volt" /> Loading host assignments...
        </div>
      ) : accessError ? (
        <div className="rounded-3xl border border-flare/40 bg-turf p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-flare" />
          <h2 className="mt-3 font-display text-2xl uppercase text-chalk">{accessError}</h2>
          <p className="mt-2 text-sm text-mute">
            Sign in with a WhatsApp account whose profile role is <code className="text-volt">host</code> or{" "}
            <code className="text-volt">ops_admin</code>.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {!user && (
              <button
                type="button"
                onClick={openAuth}
                className="rounded-full bg-volt px-6 py-2.5 font-display text-lg uppercase text-pitch hover:bg-chalk"
              >
                Verify WhatsApp OTP
              </button>
            )}
            <Link
              href="/admin"
              className="rounded-full border border-line bg-pitch px-5 py-2.5 font-mono text-xs uppercase text-chalk hover:border-volt"
            >
              Ops Admin Portal
            </Link>
          </div>
        </div>
      ) : games.length === 0 ? (
        <div className="rounded-3xl border border-line bg-turf p-10 text-center">
          <p className="font-display text-2xl uppercase text-chalk">No Matches Assigned Yet</p>
          <p className="mt-2 text-sm text-mute">
            Ask Ops Admin to assign your host profile to a scheduled fixture in <Link href="/admin" className="text-volt underline">/admin</Link>.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Match Selector Bar */}
          <div className="grid grid-cols-1 gap-4 rounded-3xl border border-line bg-turf p-5 md:grid-cols-12 md:items-center">
            <div className="md:col-span-6">
              <label htmlFor="wf-host-game" className="mb-1.5 block font-mono text-[10px] uppercase tracking-widest text-mute">
                Active Fixture
              </label>
              <select
                id="wf-host-game"
                value={selectedGame?.id ?? ""}
                onChange={(e) => setSelectedGameId(e.target.value)}
                className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm font-medium text-chalk focus:border-volt focus:outline-none"
              >
                {games.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title} · {g.dateLabel} {g.timeLabel} [{g.status}]
                  </option>
                ))}
              </select>
            </div>

            {selectedGame && (
              <div className="grid grid-cols-3 gap-3 md:col-span-6">
                <div className="rounded-2xl border border-line bg-pitch/80 p-3">
                  <span className="block font-mono text-[10px] text-mute">CHECKED IN</span>
                  <strong className="font-display text-2xl text-volt">
                    {checkedInCount} / {selectedGame.capacity}
                  </strong>
                </div>
                <div className="rounded-2xl border border-line bg-pitch/80 p-3">
                  <span className="block font-mono text-[10px] text-mute">TURF CASH/QR</span>
                  <strong className="font-display text-2xl text-chalk">₹{turfCollectedTotal}</strong>
                </div>
                <div className="rounded-2xl border border-line bg-pitch/80 p-3">
                  <span className="block font-mono text-[10px] text-mute">STATUS</span>
                  <strong className="font-mono text-xs text-volt">{selectedGame.status}</strong>
                </div>
              </div>
            )}
          </div>

          {banner && (
            <div
              className={`rounded-2xl border px-4 py-3 text-sm ${
                banner.kind === "ok"
                  ? "border-volt/50 bg-volt/10 text-volt"
                  : banner.kind === "warn"
                  ? "border-amber-400/50 bg-amber-500/10 text-amber-300"
                  : "border-flare/50 bg-flare/10 text-flare"
              }`}
            >
              {banner.text}
            </div>
          )}

          {/* Mode Tabs */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("gate")}
              className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 font-mono text-xs font-bold uppercase transition-colors ${
                activeTab === "gate" ? "bg-volt text-pitch" : "border border-line bg-turf text-mute hover:text-chalk"
              }`}
            >
              <QrCode className="h-4 w-4" /> Gate Check-In ({selectedGame?.bookings.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("results")}
              className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 font-mono text-xs font-bold uppercase transition-colors ${
                activeTab === "results" ? "bg-volt text-pitch" : "border border-line bg-turf text-mute hover:text-chalk"
              }`}
            >
              <Trophy className="h-4 w-4" /> Full-Time Stats &amp; No-Shows
            </button>
          </div>

          {selectedGame && activeTab === "gate" && (
            <div className="space-y-6">
              {/* Scanner Input */}
              <form onSubmit={handleScanSubmit} className="rounded-3xl border border-line bg-turf p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="wf-scan-input" className="font-mono text-[11px] uppercase tracking-wider text-volt">
                    Scan QR URL or Enter Ticket Code
                  </label>
                  <button
                    type="button"
                    onClick={cameraActive ? stopCamera : startCameraScanner}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-pitch px-3.5 py-1 font-mono text-[11px] text-chalk hover:border-volt"
                  >
                    <Camera className="h-3.5 w-3.5 text-volt" />
                    {cameraActive ? "Stop Camera" : "Camera QR Scan"}
                  </button>
                </div>

                {cameraActive && (
                  <div className="mt-4 overflow-hidden rounded-2xl border border-volt/40 bg-pitch">
                    <video ref={videoRef} playsInline muted className="h-56 w-full object-cover" />
                  </div>
                )}

                <div className="mt-3 flex flex-col gap-3 sm:flex-row">
                  <input
                    id="wf-scan-input"
                    type="text"
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    placeholder="WF-XXXX-1234 or paste /verify?code=... URL"
                    className="h-12 flex-1 rounded-xl border border-line bg-pitch px-4 font-mono text-sm text-chalk placeholder:text-mute/50 focus:border-volt focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busyBooking !== null}
                    className="h-12 rounded-xl bg-volt px-6 font-display text-lg uppercase tracking-wider text-pitch hover:bg-chalk disabled:opacity-50"
                  >
                    {busyBooking ? "Verifying..." : "Verify & Check In"}
                  </button>
                </div>
              </form>

              {/* Roster Cards */}
              <div className="rounded-3xl border border-line bg-turf p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="flex items-center gap-2 font-display text-2xl uppercase text-chalk">
                    <Users className="h-5 w-5 text-volt" /> Matchday Squad Roster
                  </h2>
                  <div className="relative w-full sm:w-72">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mute" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter player, phone or code..."
                      className="h-10 w-full rounded-xl border border-line bg-pitch pl-9 pr-3 text-xs text-chalk focus:border-volt focus:outline-none"
                    />
                  </div>
                </div>

                {filteredBookings.length === 0 ? (
                  <p className="py-10 text-center text-sm text-mute">No active bookings match this filter.</p>
                ) : (
                  <div className="space-y-3">
                    {filteredBookings.map((b) => {
                      const isQueuedOffline = offlineQueue.some((q) => q.ticketCode === b.ticketCode);
                      const checked = b.status === "CHECKED_IN" || isQueuedOffline;
                      const needsTurfCollection = b.status === "RESERVED_TURF";
                      const mode = collectModeByBooking[b.bookingId] ?? "upi_qr";

                      return (
                        <div
                          key={b.bookingId}
                          className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-pitch/70 p-4 sm:flex-row sm:items-center"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-volt">{b.ticketCode}</span>
                              <span className="rounded-full bg-turf px-2.5 py-0.5 font-mono text-[10px] text-chalk">
                                {b.spots} spot{b.spots > 1 ? "s" : ""} · {b.primaryPos}
                              </span>
                              {b.teams.length > 0 && (
                                <span className="rounded-full bg-volt/15 px-2.5 py-0.5 font-mono text-[10px] text-volt">
                                  {b.teams.join(" / ")} Bib
                                </span>
                              )}
                              <span
                                className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] uppercase ${
                                  checked
                                    ? "bg-volt/20 text-volt"
                                    : needsTurfCollection
                                    ? "bg-amber-400/20 text-amber-300"
                                    : b.status === "NO_SHOW"
                                    ? "bg-flare/20 text-flare"
                                    : "bg-turf text-mute"
                                }`}
                              >
                                {isQueuedOffline ? "QUEUED OFFLINE" : b.status}
                              </span>
                            </div>

                            <p className="font-medium text-chalk">{b.contactName}</p>
                            <p className="flex items-center gap-2 font-mono text-xs text-mute">
                              <Phone className="h-3 w-3 text-volt" /> {b.contactPhone} ·{" "}
                              {needsTurfCollection ? `DUE AT TURF: ₹${b.totalInr}` : `Paid ₹${b.totalInr} (${b.payMethod})`}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {needsTurfCollection && (
                              <div className="inline-flex rounded-xl border border-line bg-turf p-1 font-mono text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => setCollectModeByBooking((m) => ({ ...m, [b.bookingId]: "upi_qr" }))}
                                  className={`rounded-lg px-2.5 py-1 ${mode === "upi_qr" ? "bg-volt font-bold text-pitch" : "text-mute"}`}
                                >
                                  UPI QR
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCollectModeByBooking((m) => ({ ...m, [b.bookingId]: "cash" }))}
                                  className={`rounded-lg px-2.5 py-1 ${mode === "cash" ? "bg-volt font-bold text-pitch" : "text-mute"}`}
                                >
                                  Cash
                                </button>
                              </div>
                            )}

                            {checked ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-volt/40 bg-volt/10 px-4 py-2 font-mono text-xs font-bold text-volt">
                                <CheckCircle2 className="h-4 w-4" />
                                {isQueuedOffline ? "Queued" : "Checked In"}
                              </span>
                            ) : b.status === "CONFIRMED" || needsTurfCollection ? (
                              <button
                                type="button"
                                disabled={busyBooking === b.ticketCode}
                                onClick={() =>
                                  void executeCheckin({
                                    ticketCode: b.ticketCode,
                                    gameId: selectedGame.id,
                                    collectedInr: needsTurfCollection ? b.totalInr : 0,
                                    collectedMode: needsTurfCollection ? mode : undefined,
                                    playerName: b.contactName,
                                  })
                                }
                                className="inline-flex items-center gap-1.5 rounded-full bg-volt px-4 py-2 font-mono text-xs font-bold uppercase text-pitch hover:bg-chalk disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" />
                                {needsTurfCollection ? `Collect ₹${b.totalInr} & Check In` : "Check In"}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {selectedGame && activeTab === "results" && (
            <div className="space-y-5 rounded-3xl border border-line bg-turf p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-2xl uppercase text-chalk">
                    <ClipboardCheck className="h-5 w-5 text-volt" /> Full-Time Score &amp; Strikes
                  </h2>
                  <p className="text-xs text-mute">
                    Record goals, clean sheets &amp; MVP for verified players, or mark absent confirmed bookings as no-shows.
                  </p>
                </div>
                {selectedGame.status === "COMPLETED" && (
                  <span className="rounded-full bg-volt/20 px-4 py-1.5 font-mono text-xs font-bold text-volt">
                    COMPLETED
                  </span>
                )}
              </div>

              <div className="space-y-3">
                {selectedGame.bookings.map((b) => {
                  const hasProfile = Boolean(b.userId);
                  const currentStat = (b.userId && statsMap[b.userId]) || {
                    goals: 0,
                    cleanSheet: false,
                    rating: "",
                    isMvp: false,
                  };
                  const canNoShow = b.status === "CONFIRMED" || b.status === "RESERVED_TURF";

                  return (
                    <div
                      key={b.bookingId}
                      className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-pitch/70 p-4 md:flex-row md:items-center"
                    >
                      <div>
                        <p className="font-medium text-chalk">
                          {b.contactName}{" "}
                          <span className="font-mono text-xs text-volt">({b.ticketCode})</span>
                        </p>
                        <p className="font-mono text-[11px] text-mute">
                          Status: {b.status} · Pos: {b.primaryPos}
                          {!hasProfile ? " · Guest UPI checkout (stats disabled)" : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
                        {hasProfile && (b.status === "CHECKED_IN" || b.status === "CONFIRMED") && (
                          <>
                            <label className="flex items-center gap-1.5 text-mute">
                              Goals
                              <input
                                type="number"
                                min={0}
                                max={20}
                                value={currentStat.goals}
                                onChange={(e) =>
                                  setStatsMap((m) => ({
                                    ...m,
                                    [b.userId!]: { ...currentStat, goals: Number(e.target.value) || 0 },
                                  }))
                                }
                                className="h-9 w-16 rounded-lg border border-line bg-turf px-2 text-center text-chalk"
                              />
                            </label>

                            <label className="flex items-center gap-1.5 text-mute">
                              <input
                                type="checkbox"
                                checked={currentStat.cleanSheet}
                                onChange={(e) =>
                                  setStatsMap((m) => ({
                                    ...m,
                                    [b.userId!]: { ...currentStat, cleanSheet: e.target.checked },
                                  }))
                                }
                                className="accent-volt"
                              />
                              CS
                            </label>

                            <label className="flex items-center gap-1.5 text-mute">
                              <input
                                type="checkbox"
                                checked={currentStat.isMvp}
                                onChange={(e) =>
                                  setStatsMap((m) => ({
                                    ...m,
                                    [b.userId!]: { ...currentStat, isMvp: e.target.checked },
                                  }))
                                }
                                className="accent-volt"
                              />
                              MVP
                            </label>
                          </>
                        )}

                        {canNoShow && (
                          <label className="flex items-center gap-1.5 rounded-lg border border-flare/40 bg-flare/10 px-2.5 py-1.5 text-flare">
                            <input
                              type="checkbox"
                              checked={Boolean(noShowMap[b.bookingId])}
                              onChange={(e) => setNoShowMap((m) => ({ ...m, [b.bookingId]: e.target.checked }))}
                              className="accent-flare"
                            />
                            No-Show
                          </label>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={submittingResults || selectedGame.status === "COMPLETED"}
                onClick={handleSubmitResults}
                className="flex h-12 w-full items-center justify-center rounded-full bg-volt font-display text-xl uppercase tracking-wider text-pitch hover:bg-chalk disabled:opacity-50"
              >
                {submittingResults
                  ? "Saving Match Results..."
                  : selectedGame.status === "COMPLETED"
                  ? "Results Already Submitted"
                  : "Complete Match & Save Stats"}
              </button>
            </div>
          )}
        </div>
      )}

      <AuthModal />
    </main>
  );
}
