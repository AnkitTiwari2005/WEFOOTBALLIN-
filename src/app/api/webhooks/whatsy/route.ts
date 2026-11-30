import { createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { getEnv, isSupabaseConfigured } from "@/lib/env";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { normalizePhoneE164 } from "@/lib/validators/common";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { enqueueWhatsAppNotification } from "@/lib/whatsapp/outbox";

export const POST = withApiHandler("webhooks.whatsy", async (req, { requestId }) => {
  const env = getEnv();
  const rawBody = await req.text();

  if (env.WHATSY_WEBHOOK_SECRET) {
    const provided = req.headers.get("x-whatsy-signature") ?? "";
    const expected = createHmac("sha256", env.WHATSY_WEBHOOK_SECRET).update(rawBody).digest("hex");
    const a = Buffer.from(provided, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new AppError("ERR_FORBIDDEN", "Invalid Whatsy webhook signature.", 401);
    }
  }

  const payload = JSON.parse(rawBody) as { from?: string; text?: string };
  const bodyText = (payload.text ?? "").trim().toUpperCase();
  if (!payload.from || !bodyText || !isSupabaseConfigured()) {
    return NextResponse.json({ ok: true, requestId, ignored: true });
  }

  let phoneE164: string;
  try {
    phoneE164 = normalizePhoneE164(payload.from);
  } catch {
    return NextResponse.json({ ok: true, requestId, ignored: true });
  }

  const db = getSupabaseAdmin();

  if (bodyText === "STOP" || bodyText === "UNSUBSCRIBE") {
    await db.from("profiles").update({ whatsapp_opted_out: true }).eq("phone_e164", phoneE164);
    return NextResponse.json({ ok: true, requestId, action: "opted_out" });
  }

  if (bodyText === "PASS" || bodyText === "TICKET" || bodyText === "LOCATION" || bodyText === "PIN") {
    const { data: latest } = await db
      .from("bookings")
      .select("ticket_code, games(title, starts_at, venues(name, lat, lng))")
      .eq("contact_phone_e164", phoneE164)
      .in("status", ["CONFIRMED", "RESERVED_TURF"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latest?.games) {
      const g = latest.games as unknown as {
        title: string;
        venues?: { name: string; lat: number; lng: number };
      };
      const mapPin = g.venues ? `https://maps.google.com/?q=${g.venues.lat},${g.venues.lng}` : "";
      await enqueueWhatsAppNotification({
        toE164: phoneE164,
        eventType: "WHATSAPP_BOT_REPLY",
        dedupeKey: `bot:${phoneE164}:${Date.now()}`,
        text: `Active Pass: ${latest.ticket_code} for ${g.title} at ${g.venues?.name ?? "Turf"}. ${mapPin ? `Pin: ${mapPin}` : ""}`,
      });
    }
  }

  return NextResponse.json({ ok: true, requestId });
});
