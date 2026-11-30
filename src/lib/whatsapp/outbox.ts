import { waitUntil } from "@vercel/functions";
import { Resend } from "resend";
import { getEnv, isSupabaseConfigured } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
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
    await resend.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to,
      subject,
      text,
    });
  } catch (err) {
    console.error("Resend fallback email failed:", err instanceof Error ? err.message : err);
  }
}

/**
 * Persists notification into notification_outbox BEFORE external dispatch so
 * temporary Whatsy / Meta downtime never causes lost booking confirmations.
 */
export async function enqueueWhatsAppNotification(params: EnqueueWhatsAppParams): Promise<void> {
  if (!isSupabaseConfigured()) {
    // Still surface cleanly via mock adapter when DB isn't attached locally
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

  const db = getSupabaseAdmin();
  const { data: profile } = await db
    .from("profiles")
    .select("whatsapp_opted_out")
    .eq("phone_e164", params.toE164)
    .maybeSingle();

  if (profile?.whatsapp_opted_out) {
    if (params.fallbackEmail) {
      await sendFallbackEmail(params.fallbackEmail, `WEFOOTBALLIN': ${params.eventType}`, params.text);
    }
    return;
  }

  const { data: row, error } = await db
    .from("notification_outbox")
    .upsert(
      {
        channel: "whatsapp",
        event_type: params.eventType,
        recipient: params.toE164,
        payload: {
          text: params.text,
          mediaUrl: params.mediaUrl,
          mediaCaption: params.mediaCaption,
          fallbackEmail: params.fallbackEmail,
        },
        status: "PENDING",
        dedupe_key: params.dedupeKey,
      },
      { onConflict: "dedupe_key", ignoreDuplicates: true }
    )
    .select("id")
    .maybeSingle();

  if (error || !row) return;

  const dispatchWork = dispatchOutboxRow(row.id).catch((err) => {
    console.error("Async WhatsApp dispatch failed; left in outbox for retry:", err);
  });

  try {
    waitUntil(dispatchWork);
  } catch {
    // Outside Vercel runtime (e.g., unit test) — execute inline
    await dispatchWork;
  }
}

export async function dispatchOutboxRow(outboxId: string): Promise<boolean> {
  const db = getSupabaseAdmin();
  const { data: item } = await db
    .from("notification_outbox")
    .select("*")
    .eq("id", outboxId)
    .in("status", ["PENDING", "RETRYING"])
    .maybeSingle();

  if (!item) return false;

  await db
    .from("notification_outbox")
    .update({ status: "SENDING", attempts: (item.attempts ?? 0) + 1 })
    .eq("id", outboxId);

  const adapter = getWhatsAppAdapter();
  const payload = item.payload as {
    text: string;
    mediaUrl?: string;
    mediaCaption?: string;
    fallbackEmail?: string;
  };

  const result = await adapter.send({
    toE164: item.recipient,
    text: payload.text,
    mediaUrl: payload.mediaUrl,
    mediaCaption: payload.mediaCaption,
    eventType: item.event_type,
  });

  if (result.ok) {
    await db
      .from("notification_outbox")
      .update({
        status: "SENT",
        provider_used: result.provider,
        provider_message_id: result.messageId ?? null,
        sent_at: new Date().toISOString(),
        last_error: null,
      })
      .eq("id", outboxId);
    return true;
  }

  const attempts = (item.attempts ?? 0) + 1;
  const maxAttempts = 5;
  const backoffMins = Math.min(60, Math.pow(3, attempts)); // 3m, 9m, 27m, 60m

  if (attempts >= maxAttempts) {
    await db
      .from("notification_outbox")
      .update({
        status: "DEAD_LETTER",
        provider_used: result.provider,
        last_error: result.error ?? "Max retries exhausted",
      })
      .eq("id", outboxId);

    if (payload.fallbackEmail) {
      await sendFallbackEmail(payload.fallbackEmail, `WEFOOTBALLIN': ${item.event_type}`, payload.text);
    }
    return false;
  }

  await db
    .from("notification_outbox")
    .update({
      status: "RETRYING",
      provider_used: result.provider,
      last_error: result.error ?? "Delivery failed",
      next_retry_at: new Date(Date.now() + backoffMins * 60_000).toISOString(),
    })
    .eq("id", outboxId);

  return false;
}
