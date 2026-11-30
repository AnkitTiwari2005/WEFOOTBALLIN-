import { createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { dbQueryOne, getDbPool } from "@/lib/db";
import { getEnv, isDatabaseConfigured } from "@/lib/env";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { normalizePhoneE164 } from "@/lib/validators/common";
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
  if (!payload.from || !bodyText || !isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, requestId, ignored: true });
  }

  let phoneE164: string;
  try {
    phoneE164 = normalizePhoneE164(payload.from);
  } catch {
    return NextResponse.json({ ok: true, requestId, ignored: true });
  }

  if (bodyText === "STOP" || bodyText === "UNSUBSCRIBE") {
    await getDbPool().query(`update public.profiles set whatsapp_opted_out = true where phone_e164 = $1`, [
      phoneE164,
    ]);
    return NextResponse.json({ ok: true, requestId, action: "opted_out" });
  }

  if (bodyText === "PASS" || bodyText === "TICKET" || bodyText === "LOCATION" || bodyText === "PIN") {
    const latest = await dbQueryOne<{
      ticket_code: string;
      title: string;
      venue_name: string;
      lat: number;
      lng: number;
    }>(
      `select b.ticket_code, g.title, v.name as venue_name, v.lat, v.lng
         from public.bookings b
         join public.games g on g.id = b.game_id
         join public.venues v on v.id = g.venue_id
        where b.contact_phone_e164 = $1
          and b.status in ('CONFIRMED', 'RESERVED_TURF')
        order by b.created_at desc
        limit 1`,
      [phoneE164]
    );

    if (latest) {
      const mapPin = `https://maps.google.com/?q=${latest.lat},${latest.lng}`;
      await enqueueWhatsAppNotification({
        toE164: phoneE164,
        eventType: "WHATSAPP_BOT_REPLY",
        dedupeKey: `bot:${phoneE164}:${Date.now()}`,
        text: `Active Pass: ${latest.ticket_code} for ${latest.title} at ${latest.venue_name}. Pin: ${mapPin}`,
      });
    }
  }

  return NextResponse.json({ ok: true, requestId });
});
