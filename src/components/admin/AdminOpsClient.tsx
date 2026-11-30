"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarPlus,
  CloudRain,
  Inbox,
  Loader2,
  MapPin,
  Plus,
  ShieldAlert,
  Sparkles,
  Sun,
  Trophy,
  Zap,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AuthModal } from "@/components/ui/AuthModal";

interface AdminGameRow {
  id: string;
  title: string;
  startsAtIso: string;
  dateLabel: string;
  timeLabel: string;
  durationMins: number;
  format: string;
  skill: string;
  priceInr: number;
  capacity: number;
  filled: number;
  status: string;
  hostId: string | null;
  hostDisplayName: string;
  weatherNote: string | null;
  isFeatured: boolean;
  allowPayAtTurf: boolean;
  venueId: string;
  venueName: string;
  zone: string;
}

interface VenueRow {
  id: string;
  name: string;
  neighborhood: string;
  zone: string;
  surface: string;
  hourly_rent_inr: number;
}

interface HostProfileRow {
  id: string;
  full_name: string;
  phone_e164: string;
  role: string;
  host_bio_tag: string | null;
}

interface HostInquiryRow {
  id: string;
  captain_name: string;
  captain_phone_e164: string;
  zone: string;
  format: string;
  duration_mins: number;
  preferred_date: string;
  preferred_time_window: string;
  need_community_fill: boolean;
  estimated_total_inr: number;
  estimated_per_player_inr: number;
  status: string;
  converted_game_id: string | null;
  ops_notes: string | null;
  created_at: string;
}

interface TournamentEntryRow {
  id: string;
  tournament_id: string;
  tournament_name: string;
  entry_type: string;
  team_name: string | null;
  captain_phone_e164: string;
  captain_email: string | null;
  company_name: string | null;
  gstin: string | null;
  preferred_pos: string | null;
  status: string;
  created_at: string;
}

function getDefaultIstDateTime(): { date: string; time: string } {
  const now = new Date(Date.now() + 24 * 3600 * 1000);
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  return {
    date: ist.toISOString().slice(0, 10),
    time: "20:00",
  };
}

export function AdminOpsClient() {
  const { user, openAuth, notify, refreshBootstrap } = useApp();
  const [tab, setTab] = useState<"matches" | "create" | "leads" | "weather">("matches");
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState("");
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [games, setGames] = useState<AdminGameRow[]>([]);
  const [venues, setVenues] = useState<VenueRow[]>([]);
  const [hosts, setHosts] = useState<HostProfileRow[]>([]);
  const [inquiries, setInquiries] = useState<HostInquiryRow[]>([]);
  const [tournamentEntries, setTournamentEntries] = useState<TournamentEntryRow[]>([]);

  // Weather state
  const [weatherState, setWeatherState] = useState<"dry" | "rain_watch" | "monsoon_hold">("dry");
  const [weatherLabel, setWeatherLabel] = useState("All Pitches Dry");
  const [weatherBanner, setWeatherBanner] = useState("");
  const [savingWeather, setSavingWeather] = useState(false);

  // Rain cancel inline panel
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState<"CANCELLED_RAIN" | "CANCELLED_OPS">("CANCELLED_RAIN");
  const [cancelMsg, setCancelMsg] = useState("Heavy waterlogging at turf — full refund initiated automatically.");
  const [flipBanner, setFlipBanner] = useState(true);
  const [submittingCancel, setSubmittingCancel] = useState(false);

  // New match form state
  const defaults = getDefaultIstDateTime();
  const [title, setTitle] = useState("Floodlight 7v7 Knockout");
  const [venueId, setVenueId] = useState("");
  const [hostId, setHostId] = useState("");
  const [kickDate, setKickDate] = useState(defaults.date);
  const [kickTime, setKickTime] = useState(defaults.time);
  const [durationMins, setDurationMins] = useState(60);
  const [format, setFormat] = useState<"5v5" | "6v6" | "7v7" | "9v9">("7v7");
  const [skill, setSkill] = useState<"Casual" | "Intermediate" | "Competitive" | "Women's Only">("Intermediate");
  const [priceInr, setPriceInr] = useState(299);
  const [capacity, setCapacity] = useState(14);
  const [allowPayAtTurf, setAllowPayAtTurf] = useState(true);
  const [isFeatured, setIsFeatured] = useState(false);
  const [vibeNote, setVibeNote] = useState("");
  const [linkedInquiryId, setLinkedInquiryId] = useState<string | null>(null);
  const [creatingGame, setCreatingGame] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setAccessError("");
    try {
      const [gRes, lRes] = await Promise.all([
        fetch("/api/admin/games", { cache: "no-store" }),
        fetch("/api/admin/leads", { cache: "no-store" }),
      ]);
      const gJson = (await gRes.json()) as {
        ok?: boolean;
        games?: AdminGameRow[];
        venues?: VenueRow[];
        hosts?: HostProfileRow[];
        weatherStatus?: { state: "dry" | "rain_watch" | "monsoon_hold"; label: string; alertBanner: string | null };
        error?: { message?: string };
      };
      if (!gRes.ok || !gJson.ok) {
        setAccessError(gJson.error?.message ?? "Ops admin authorization required.");
        return;
      }

      setGames(gJson.games ?? []);
      setVenues(gJson.venues ?? []);
      setHosts(gJson.hosts ?? []);
      if (gJson.venues?.[0] && !venueId) setVenueId(gJson.venues[0].id);
      if (gJson.hosts?.[0] && !hostId) setHostId(gJson.hosts[0].id);
      if (gJson.weatherStatus) {
        setWeatherState(gJson.weatherStatus.state);
        setWeatherLabel(gJson.weatherStatus.label);
        setWeatherBanner(gJson.weatherStatus.alertBanner ?? "");
      }

      if (lRes.ok) {
        const lJson = (await lRes.json()) as {
          ok?: boolean;
          inquiries?: HostInquiryRow[];
          tournamentEntries?: TournamentEntryRow[];
        };
        if (lJson.ok) {
          setInquiries(lJson.inquiries ?? []);
          setTournamentEntries(lJson.tournamentEntries ?? []);
        }
      }
    } catch {
      setAccessError("Unable to load Ops Admin console.");
    } finally {
      setLoading(false);
    }
  }, [hostId, venueId]);

  useEffect(() => {
    void loadAll();
  }, [user?.id, user?.role]);

  const handleCreateGame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!venueId || !kickDate || !kickTime) return;
    setCreatingGame(true);
    setBanner(null);
    try {
      const startsAtIso = `${kickDate}T${kickTime}:00+05:30`;
      const chosenHost = hosts.find((h) => h.id === hostId);
      const res = await fetch("/api/admin/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          venueId,
          hostId: hostId || undefined,
          hostDisplayName: chosenHost?.full_name,
          hostTag: chosenHost?.host_bio_tag ?? "Verified Host",
          startsAtIso,
          durationMins,
          format,
          skill,
          priceInr,
          capacity,
          allowPayAtTurf,
          isFeatured,
          vibeNote: vibeNote.trim() || null,
          hostInquiryId: linkedInquiryId,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setBanner({ kind: "err", text: json.error?.message ?? "Failed to publish match." });
        return;
      }
      setBanner({ kind: "ok", text: `Published "${title}" to live Matchday Board!` });
      setLinkedInquiryId(null);
      setTab("matches");
      notify("Match Published", title);
      await Promise.all([loadAll(), refreshBootstrap()]);
    } catch {
      setBanner({ kind: "err", text: "Network error publishing match." });
    } finally {
      setCreatingGame(false);
    }
  };

  const handleRainCancel = async (gameId: string) => {
    setSubmittingCancel(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/games/${encodeURIComponent(gameId)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: cancelReason,
          message: cancelMsg.trim(),
          flipSiteBanner: flipBanner,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        affectedBookings?: number;
        refundedCount?: number;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setBanner({ kind: "err", text: json.error?.message ?? "Rainout cancel failed." });
        return;
      }
      setCancellingId(null);
      setBanner({
        kind: "ok",
        text: `Match cancelled (${json.affectedBookings ?? 0} bookings notified, ${json.refundedCount ?? 0} Razorpay refund(s) issued).`,
      });
      await Promise.all([loadAll(), refreshBootstrap()]);
    } catch {
      setBanner({ kind: "err", text: "Network error cancelling match." });
    } finally {
      setSubmittingCancel(false);
    }
  };

  const handleSaveWeather = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWeather(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/settings/weather", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state: weatherState,
          label: weatherLabel,
          alertBanner: weatherBanner.trim() || null,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setBanner({ kind: "err", text: json.error?.message ?? "Failed to update pitch weather." });
        return;
      }
      setBanner({ kind: "ok", text: `Updated pitch weather banner -> ${weatherLabel}` });
      await refreshBootstrap();
    } catch {
      setBanner({ kind: "err", text: "Network error saving weather banner." });
    } finally {
      setSavingWeather(false);
    }
  };

  const updateLeadStatus = async (kind: "host_inquiry" | "tournament_entry", id: string, status: string) => {
    setBanner(null);
    try {
      const res = await fetch("/api/admin/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id, status }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setBanner({ kind: "err", text: json.error?.message ?? "Failed to update status." });
        return;
      }
      await loadAll();
    } catch {
      setBanner({ kind: "err", text: "Failed to update status." });
    }
  };

  const convertInquiryToMatch = (inq: HostInquiryRow) => {
    const matchingVenue = venues.find((v) => v.zone === inq.zone) ?? venues[0];
    setTitle(`${inq.format} Community Game (${inq.zone})`);
    if (matchingVenue) setVenueId(matchingVenue.id);
    setKickDate(inq.preferred_date);
    setDurationMins(inq.duration_mins);
    if (inq.format === "5v5" || inq.format === "6v6" || inq.format === "7v7" || inq.format === "9v9") {
      setFormat(inq.format);
      setCapacity(inq.format === "5v5" ? 10 : inq.format === "6v6" ? 12 : inq.format === "7v7" ? 14 : 18);
    }
    setPriceInr(inq.estimated_per_player_inr);
    setVibeNote(`Hosted by ${inq.captain_name} (${inq.preferred_time_window})`);
    setLinkedInquiryId(inq.id);
    setTab("create");
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-12 text-chalk sm:px-6">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/"
            className="mb-3 inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-mute hover:text-volt"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Pitch
          </Link>
          <h1 className="font-display text-4xl uppercase tracking-tight text-chalk sm:text-5xl">
            Ops <span className="text-volt">Control Room</span>
          </h1>
          <p className="mt-1 text-sm text-mute">
            Publish matches, manage monsoon rainout refunds, convert host leads, and broadcast NCR pitch status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/host"
            className="rounded-full border border-line bg-turf px-4 py-2 font-mono text-xs uppercase text-chalk hover:border-volt"
          >
            Host Gate Desk
          </Link>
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
              Admin Sign In
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-3xl border border-line bg-turf py-20 font-mono text-sm text-mute">
          <Loader2 className="h-5 w-5 animate-spin text-volt" /> Loading Ops Control Room...
        </div>
      ) : accessError ? (
        <div className="rounded-3xl border border-flare/40 bg-turf p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-flare" />
          <h2 className="mt-3 font-display text-2xl uppercase text-chalk">{accessError}</h2>
          <p className="mt-2 text-sm text-mute">
            Sign in with a verified WhatsApp account promoted to <code className="text-volt">ops_admin</code> via{" "}
            <code className="text-volt">npx tsx scripts/make-admin.ts +91XXXXXXXXXX ops_admin</code>.
          </p>
          {!user && (
            <button
              type="button"
              onClick={openAuth}
              className="mt-6 rounded-full bg-volt px-6 py-2.5 font-display text-lg uppercase text-pitch hover:bg-chalk"
            >
              Verify WhatsApp OTP
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Tabs */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTab("matches")}
              className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 font-mono text-xs font-bold uppercase ${
                tab === "matches" ? "bg-volt text-pitch" : "border border-line bg-turf text-mute hover:text-chalk"
              }`}
            >
              <Zap className="h-4 w-4" /> Matches ({games.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("create")}
              className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 font-mono text-xs font-bold uppercase ${
                tab === "create" ? "bg-volt text-pitch" : "border border-line bg-turf text-mute hover:text-chalk"
              }`}
            >
              <Plus className="h-4 w-4" /> Publish Match
            </button>
            <button
              type="button"
              onClick={() => setTab("leads")}
              className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 font-mono text-xs font-bold uppercase ${
                tab === "leads" ? "bg-volt text-pitch" : "border border-line bg-turf text-mute hover:text-chalk"
              }`}
            >
              <Inbox className="h-4 w-4" /> Inbox ({inquiries.length + tournamentEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("weather")}
              className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 font-mono text-xs font-bold uppercase ${
                tab === "weather" ? "bg-volt text-pitch" : "border border-line bg-turf text-mute hover:text-chalk"
              }`}
            >
              <CloudRain className="h-4 w-4" /> Pitch Weather ({weatherState})
            </button>
          </div>

          {banner && (
            <div
              className={`rounded-2xl border px-4 py-3 text-sm ${
                banner.kind === "ok"
                  ? "border-volt/50 bg-volt/10 text-volt"
                  : "border-flare/50 bg-flare/10 text-flare"
              }`}
            >
              {banner.text}
            </div>
          )}

          {tab === "matches" && (
            <div className="space-y-4">
              {games.map((g) => (
                <div key={g.id} className="rounded-3xl border border-line bg-turf p-5">
                  <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-bold uppercase ${
                            g.status === "SCHEDULED"
                              ? "bg-volt/20 text-volt"
                              : g.status.startsWith("CANCELLED")
                              ? "bg-flare/20 text-flare"
                              : "bg-pitch text-mute"
                          }`}
                        >
                          {g.status}
                        </span>
                        <span className="text-mute">{g.format} · {g.skill} · ₹{g.priceInr}</span>
                        {g.isFeatured && <span className="text-volt">★ FEATURED</span>}
                      </div>

                      <h2 className="mt-2 font-display text-2xl uppercase text-chalk">{g.title}</h2>
                      <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-mute">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-volt" /> {g.venueName} ({g.zone})
                        </span>
                        <span>{g.dateLabel} · {g.timeLabel}</span>
                        <span>Host: {g.hostDisplayName}</span>
                        <strong className="font-mono text-chalk">{g.filled}/{g.capacity} spots</strong>
                      </p>
                      {g.weatherNote && (
                        <p className="mt-1.5 font-mono text-xs text-amber-300">Note: {g.weatherNote}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/host?g=${encodeURIComponent(g.id)}`}
                        className="rounded-full border border-line bg-pitch px-4 py-2 font-mono text-xs uppercase text-chalk hover:border-volt"
                      >
                        Host Desk
                      </Link>
                      {g.status === "SCHEDULED" && (
                        <button
                          type="button"
                          onClick={() => setCancellingId((prev) => (prev === g.id ? null : g.id))}
                          className="inline-flex items-center gap-1.5 rounded-full border border-flare/50 bg-flare/10 px-4 py-2 font-mono text-xs font-bold uppercase text-flare hover:bg-flare/20"
                        >
                          <CloudRain className="h-3.5 w-3.5" /> Rainout Cancel &amp; Refund
                        </button>
                      )}
                    </div>
                  </div>

                  {cancellingId === g.id && (
                    <div className="mt-4 space-y-3 rounded-2xl border border-flare/40 bg-pitch p-4">
                      <p className="font-mono text-xs uppercase text-flare">
                        Confirm Automated Refund &amp; Cancellation ({g.filled} spot(s))
                      </p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <select
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value as "CANCELLED_RAIN" | "CANCELLED_OPS")}
                          className="h-10 rounded-xl border border-line bg-turf px-3 text-xs text-chalk"
                        >
                          <option value="CANCELLED_RAIN">CANCELLED_RAIN (Monsoon)</option>
                          <option value="CANCELLED_OPS">CANCELLED_OPS (Turf Issue)</option>
                        </select>
                        <input
                          type="text"
                          value={cancelMsg}
                          onChange={(e) => setCancelMsg(e.target.value)}
                          placeholder="Player WhatsApp notice..."
                          className="h-10 rounded-xl border border-line bg-turf px-3 text-xs text-chalk sm:col-span-2"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="flex items-center gap-2 font-mono text-xs text-mute">
                          <input
                            type="checkbox"
                            checked={flipBanner}
                            onChange={(e) => setFlipBanner(e.target.checked)}
                            className="accent-volt"
                          />
                          Also switch site-wide Weather Ticker to Rain Watch
                        </label>
                        <button
                          type="button"
                          disabled={submittingCancel}
                          onClick={() => handleRainCancel(g.id)}
                          className="rounded-full bg-flare px-5 py-2 font-mono text-xs font-bold uppercase text-chalk disabled:opacity-50"
                        >
                          {submittingCancel ? "Refunding..." : "Execute Cancel & Refund"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === "create" && (
            <form onSubmit={handleCreateGame} className="space-y-5 rounded-3xl border border-line bg-turf p-6">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-2xl uppercase text-chalk">
                  <CalendarPlus className="h-5 w-5 text-volt" /> Publish Match to Live Board
                </h2>
                {linkedInquiryId && (
                  <span className="rounded-full bg-volt/15 px-3 py-1 font-mono text-[11px] text-volt">
                    Converting Lead Inquiry
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Match Title</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk focus:border-volt focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Turf Venue</label>
                  <select
                    value={venueId}
                    onChange={(e) => setVenueId(e.target.value)}
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk focus:border-volt focus:outline-none"
                  >
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.zone} · ₹{v.hourly_rent_inr}/hr)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Assigned Match Host</label>
                  <select
                    value={hostId}
                    onChange={(e) => setHostId(e.target.value)}
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk focus:border-volt focus:outline-none"
                  >
                    {hosts.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.full_name} ({h.role})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Kickoff Date (IST)</label>
                  <input
                    type="date"
                    required
                    value={kickDate}
                    onChange={(e) => setKickDate(e.target.value)}
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Kickoff Time (IST)</label>
                  <input
                    type="time"
                    required
                    value={kickTime}
                    onChange={(e) => setKickTime(e.target.value)}
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Format</label>
                  <select
                    value={format}
                    onChange={(e) => setFormat(e.target.value as "5v5" | "6v6" | "7v7" | "9v9")}
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                  >
                    <option value="5v5">5v5</option>
                    <option value="6v6">6v6</option>
                    <option value="7v7">7v7</option>
                    <option value="9v9">9v9</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Skill Tier</label>
                  <select
                    value={skill}
                    onChange={(e) =>
                      setSkill(e.target.value as "Casual" | "Intermediate" | "Competitive" | "Women's Only")
                    }
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                  >
                    <option value="Casual">Casual</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Competitive">Competitive</option>
                    <option value="Women's Only">Women&apos;s Only</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Price per Spot (₹)</label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={priceInr}
                    onChange={(e) => setPriceInr(Number(e.target.value) || 0)}
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Capacity (6-26)</label>
                  <input
                    type="number"
                    min={6}
                    max={26}
                    value={capacity}
                    onChange={(e) => setCapacity(Number(e.target.value) || 14)}
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Duration (Mins)</label>
                  <input
                    type="number"
                    min={30}
                    max={180}
                    step={15}
                    value={durationMins}
                    onChange={(e) => setDurationMins(Number(e.target.value) || 60)}
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Vibe / Matchday Note</label>
                  <input
                    type="text"
                    value={vibeNote}
                    onChange={(e) => setVibeNote(e.target.value)}
                    placeholder="Bibs provided, water coolers on pitch"
                    className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-6 font-mono text-xs text-mute">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={allowPayAtTurf}
                    onChange={(e) => setAllowPayAtTurf(e.target.checked)}
                    className="accent-volt"
                  />
                  Allow Pay-at-Turf (Verified OTP Players)
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isFeatured}
                    onChange={(e) => setIsFeatured(e.target.checked)}
                    className="accent-volt"
                  />
                  Highlight in Homepage Hero
                </label>
              </div>

              <button
                type="submit"
                disabled={creatingGame}
                className="flex h-12 w-full items-center justify-center rounded-full bg-volt font-display text-xl uppercase tracking-wider text-pitch hover:bg-chalk disabled:opacity-50"
              >
                {creatingGame ? "Publishing..." : "Publish Match Live"}
              </button>
            </form>
          )}

          {tab === "leads" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Host Inquiries */}
              <div className="space-y-4 rounded-3xl border border-line bg-turf p-5">
                <h2 className="flex items-center gap-2 font-display text-2xl uppercase text-chalk">
                  <Sparkles className="h-5 w-5 text-volt" /> Host Pitch Requests ({inquiries.length})
                </h2>
                {inquiries.length === 0 ? (
                  <p className="text-sm text-mute">No host inquiries yet.</p>
                ) : (
                  inquiries.map((inq) => (
                    <div key={inq.id} className="space-y-3 rounded-2xl border border-line bg-pitch/80 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-chalk">{inq.captain_name}</strong>
                        <span className="rounded-full bg-turf px-2.5 py-0.5 font-mono text-[10px] text-volt">
                          {inq.status}
                        </span>
                      </div>
                      <p className="font-mono text-xs text-mute">
                        {inq.captain_phone_e164} · {inq.zone} · {inq.format} ({inq.duration_mins}m)
                      </p>
                      <p className="font-mono text-xs text-mute">
                        {inq.preferred_date} ({inq.preferred_time_window}) · Est ₹{inq.estimated_total_inr} (₹
                        {inq.estimated_per_player_inr}/player)
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <select
                          value={inq.status}
                          onChange={(e) => void updateLeadStatus("host_inquiry", inq.id, e.target.value)}
                          className="h-8 rounded-lg border border-line bg-turf px-2 font-mono text-[11px] text-chalk"
                        >
                          {["NEW", "CONTACTED", "QUOTED", "DEPOSIT_PAID", "CONVERTED", "CLOSED"].map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        {!inq.converted_game_id && (
                          <button
                            type="button"
                            onClick={() => convertInquiryToMatch(inq)}
                            className="rounded-full bg-volt px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase text-pitch hover:bg-chalk"
                          >
                            Convert to Match
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Tournament Entries */}
              <div className="space-y-4 rounded-3xl border border-line bg-turf p-5">
                <h2 className="flex items-center gap-2 font-display text-2xl uppercase text-chalk">
                  <Trophy className="h-5 w-5 text-volt" /> League Registrations ({tournamentEntries.length})
                </h2>
                {tournamentEntries.length === 0 ? (
                  <p className="text-sm text-mute">No tournament registrations yet.</p>
                ) : (
                  tournamentEntries.map((te) => (
                    <div key={te.id} className="space-y-2 rounded-2xl border border-line bg-pitch/80 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-chalk">{te.team_name || `Solo (${te.preferred_pos ?? "FLEX"})`}</strong>
                        <span className="rounded-full bg-turf px-2.5 py-0.5 font-mono text-[10px] text-volt">
                          {te.status}
                        </span>
                      </div>
                      <p className="text-xs text-volt">{te.tournament_name}</p>
                      <p className="font-mono text-xs text-mute">
                        {te.entry_type} · {te.captain_phone_e164}
                        {te.captain_email ? ` · ${te.captain_email}` : ""}
                      </p>
                      {te.company_name && (
                        <p className="font-mono text-[11px] text-mute">
                          Corp: {te.company_name} {te.gstin ? `(GSTIN: ${te.gstin})` : ""}
                        </p>
                      )}
                      <select
                        value={te.status}
                        onChange={(e) => void updateLeadStatus("tournament_entry", te.id, e.target.value)}
                        className="mt-1 h-8 rounded-lg border border-line bg-turf px-2 font-mono text-[11px] text-chalk"
                      >
                        {["PENDING", "APPROVED", "PAID", "WAITLISTED"].map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "weather" && (
            <form onSubmit={handleSaveWeather} className="max-w-xl space-y-4 rounded-3xl border border-line bg-turf p-6">
              <h2 className="flex items-center gap-2 font-display text-2xl uppercase text-chalk">
                <Sun className="h-5 w-5 text-volt" /> NCR Pitch Weather &amp; Rain Ticker
              </h2>
              <div>
                <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Pitch Condition State</label>
                <select
                  value={weatherState}
                  onChange={(e) => {
                    const next = e.target.value as "dry" | "rain_watch" | "monsoon_hold";
                    setWeatherState(next);
                    if (next === "dry") setWeatherLabel("All Pitches Dry");
                    if (next === "rain_watch") setWeatherLabel("Rain Watch Active");
                    if (next === "monsoon_hold") setWeatherLabel("Monsoon Hold Active");
                  }}
                  className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                >
                  <option value="dry">dry — All Pitches Dry</option>
                  <option value="rain_watch">rain_watch — Rain Watch Active</option>
                  <option value="monsoon_hold">monsoon_hold — Monsoon Hold Active</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">Footer / Status Label</label>
                <input
                  type="text"
                  required
                  value={weatherLabel}
                  onChange={(e) => setWeatherLabel(e.target.value)}
                  className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[11px] uppercase text-mute">
                  Optional Alert Banner Message
                </label>
                <input
                  type="text"
                  value={weatherBanner}
                  onChange={(e) => setWeatherBanner(e.target.value)}
                  placeholder="Light drizzle in Saket — matches playing as scheduled"
                  className="h-11 w-full rounded-xl border border-line bg-pitch px-3.5 text-sm text-chalk"
                />
              </div>
              <button
                type="submit"
                disabled={savingWeather}
                className="flex h-11 w-full items-center justify-center rounded-full bg-volt font-display text-lg uppercase tracking-wider text-pitch hover:bg-chalk disabled:opacity-50"
              >
                {savingWeather ? "Updating..." : "Broadcast Weather Status"}
              </button>
            </form>
          )}
        </div>
      )}

      <AuthModal />
    </main>
  );
}
