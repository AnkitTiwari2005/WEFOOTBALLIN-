import { waitUntil } from "@vercel/functions";
import { Resend } from "resend";
import { dbQueryOne, getDbPool } from "@/lib/db";
import { getEnv, isDatabaseConfigured } from "@/lib/env";
import { getWhatsAppAdapter } from "@/lib/whatsapp/adapter";

export interface EnqueueWhatsAppParams {
  toE164: string;
  text: string;
  eventType: string;
  dedupeKey: string;
  mediaUrl?: string;
  mediaCaption?: string;
  fallbackEmail?: string;
}

async function sendFallbackEmail(to: string, subject: string, text: string) {
  const env = getEnv();
  if (!env.RESEND_API_KEY) return;
  try {
    const resend = new Resend(env.RESEND_API_KEY);
    await resend.emails.send({ from: env.RESEND_FROM_EMAIL, to, subject, text });
  } catch (err) {
    console.error("Resend fallback email failed:", err instanceof Error ? err.message : err);
  }
}

export async function enqueueWhatsAppNotification(params: EnqueueWhatsAppParams): Promise<void> {
  if (!isDatabaseConfigured()) {
    const adapter = getWhatsAppAdapter();
    await adapter.send({
      toE164: params.toE164,
      text: params.text,
      mediaUrl: params.mediaUrl,
      mediaCaption: params.mediaCaption,
      eventType: params.eventType,
    });
    return;
  }

  const profile = await dbQueryOne<{ whatsapp_opted_out: boolean }>(
    `select whatsapp_opted_out from public.profiles where phone_e164 = $1`,
    [params.toE164]
  );

  if (profile?.whatsapp_opted_out) {
    if (params.fallbackEmail) {
      await sendFallbackEmail(params.fallbackEmail, `WEFOOTBALLIN': ${params.eventType}`, params.text);
    }
    return;
  }

  const row = await dbQueryOne<{ id: string }>(
    `insert into public.notification_outbox (channel, event_type, recipient, payload, status, dedupe_key)
     values ('whatsapp', $1, $2, $3::jsonb, 'PENDING', $4)
     on conflict (dedupe_key) do nothing
     returning id`,
    [
      params.eventType,
      params.toE164,
      JSON.stringify({
        text: params.text,
        mediaUrl: params.mediaUrl,
        mediaCaption: params.mediaCaption,
        fallbackEmail: params.fallbackEmail,
      }),
      params.dedupeKey,
    ]
  );

  if (!row) return;

  const dispatchWork = dispatchOutboxRow(row.id).catch((err) => {
    console.error("Async WhatsApp dispatch error:", err);
  });

  try {
    waitUntil(dispatchWork);
  } catch {
    await dispatchWork;
  }
}

export async function dispatchOutboxRow(outboxId: string): Promise<boolean> {
  const pool = getDbPool();
  const item = await dbQueryOne<{
    id: string;
    recipient: string;
    event_type: string;
    attempts: number;
    payload: { text: string; mediaUrl?: string; mediaCaption?: string; fallbackEmail?: string };
  }>(
    `select id, recipient, event_type, attempts, payload
       from public.notification_outbox
      where id = $1 and status in ('PENDING', 'RETRYING')`,
    [outboxId]
  );

  if (!item) return false;

  const nextAttempts = (item.attempts ?? 0) + 1;
  await pool.query(
    `update public.notification_outbox set status = 'SENDING', attempts = $2 where id = $1`,
    [outboxId, nextAttempts]
  );

  const result = await getWhatsAppAdapter().send({
    toE164: item.recipient,
    text: item.payload.text,
    mediaUrl: item.payload.mediaUrl,
    mediaCaption: item.payload.mediaCaption,
    eventType: item.event_type,
  });

  if (result.ok) {
    await pool.query(
      `update public.notification_outbox
          set status = 'SENT', provider_used = $2, provider_message_id = $3, sent_at = now(), last_error = null
        where id = $1`,
      [outboxId, result.provider, result.messageId ?? null]
    );
    return true;
  }

  const maxAttempts = 5;
  if (nextAttempts >= maxAttempts) {
    await pool.query(
      `update public.notification_outbox set status = 'DEAD_LETTER', provider_used = $2, last_error = $3 where id = $1`,
      [outboxId, result.provider, result.error ?? "Max retries exhausted"]
    );
    if (item.payload.fallbackEmail) {
      await sendFallbackEmail(item.payload.fallbackEmail, `WEFOOTBALLIN': ${item.event_type}`, item.payload.text);
    }
    return false;
  }

  const backoffMins = Math.min(60, Math.pow(3, nextAttempts));
  await pool.query(
    `update public.notification_outbox
        set status = 'RETRYING', provider_used = $2, last_error = $3,
            next_retry_at = now() + make_interval(mins => $4)
      where id = $1`,
    [outboxId, result.provider, result.error ?? "Delivery failed", backoffMins]
  );
  return false;
}
