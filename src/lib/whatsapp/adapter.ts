import { getEnv } from "@/lib/env";

export interface WhatsAppPayload {
  toE164: string;
  text: string;
  mediaUrl?: string;
  mediaCaption?: string;
  eventType: string;
}

export interface WhatsAppSendResult {
  ok: boolean;
  provider: "mock" | "whatsy" | "meta";
  messageId?: string;
  error?: string;
}

export interface WhatsAppAdapter {
  readonly name: "mock" | "whatsy" | "meta";
  send(payload: WhatsAppPayload): Promise<WhatsAppSendResult>;
  healthCheck(): Promise<{ ok: boolean; detail: string }>;
}

/**
 * Custom Whatsy HTTP Adapter stub.
 * Configured via WHATSY_BASE_URL + WHATSY_API_KEY once you plug in your software's exact endpoint contract.
 */
class WhatsyCustomAdapter implements WhatsAppAdapter {
  readonly name = "whatsy" as const;

  async send(payload: WhatsAppPayload): Promise<WhatsAppSendResult> {
    const env = getEnv();
    if (!env.WHATSY_BASE_URL || !env.WHATSY_API_KEY) {
      return { ok: false, provider: "whatsy", error: "WHATSY_BASE_URL or WHATSY_API_KEY missing" };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(`${env.WHATSY_BASE_URL.replace(/\/$/, "")}/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.WHATSY_API_KEY}`,
          "x-api-key": env.WHATSY_API_KEY,
        },
        body: JSON.stringify({
          to: payload.toE164,
          text: payload.text,
          mediaUrl: payload.mediaUrl,
          caption: payload.mediaCaption,
          eventType: payload.eventType,
        }),
        signal: controller.signal,
      });

      const body = (await res.json().catch(() => ({}))) as { id?: string; messageId?: string; error?: string };
      if (!res.ok) {
        return {
          ok: false,
          provider: "whatsy",
          error: body.error ?? `HTTP ${res.status}`,
        };
      }
      return { ok: true, provider: "whatsy", messageId: body.messageId ?? body.id ?? `w_${Date.now()}` };
    } catch (err) {
      return {
        ok: false,
        provider: "whatsy",
        error: err instanceof Error ? err.message : "Whatsy upstream request failed",
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async healthCheck(): Promise<{ ok: boolean; detail: string }> {
    const env = getEnv();
    if (!env.WHATSY_BASE_URL || !env.WHATSY_API_KEY) {
      return { ok: false, detail: "Not configured" };
    }
    try {
      const res = await fetch(`${env.WHATSY_BASE_URL.replace(/\/$/, "")}/health`, {
        headers: { "x-api-key": env.WHATSY_API_KEY },
      });
      return { ok: res.ok, detail: `HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Health check unreachable" };
    }
  }
}

class MetaCloudAdapter implements WhatsAppAdapter {
  readonly name = "meta" as const;

  async send(payload: WhatsAppPayload): Promise<WhatsAppSendResult> {
    const env = getEnv();
    if (!env.META_WA_PHONE_NUMBER_ID || !env.META_WA_ACCESS_TOKEN) {
      return { ok: false, provider: "meta", error: "Meta Cloud API credentials missing" };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const toDigits = payload.toE164.replace(/^\+/, "");
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${env.META_WA_PHONE_NUMBER_ID}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${env.META_WA_ACCESS_TOKEN}`,
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: toDigits,
            type: "text",
            text: { body: payload.text },
          }),
          signal: controller.signal,
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        messages?: { id: string }[];
        error?: { message?: string };
      };
      if (!res.ok) {
        return { ok: false, provider: "meta", error: data.error?.message ?? `HTTP ${res.status}` };
      }
      return { ok: true, provider: "meta", messageId: data.messages?.[0]?.id };
    } catch (err) {
      return { ok: false, provider: "meta", error: err instanceof Error ? err.message : "Meta API error" };
    } finally {
      clearTimeout(timer);
    }
  }

  async healthCheck(): Promise<{ ok: boolean; detail: string }> {
    const env = getEnv();
    return {
      ok: Boolean(env.META_WA_PHONE_NUMBER_ID && env.META_WA_ACCESS_TOKEN),
      detail: env.META_WA_PHONE_NUMBER_ID ? "Configured" : "Not configured",
    };
  }
}

class MockWhatsAppAdapter implements WhatsAppAdapter {
  readonly name = "mock" as const;

  async send(payload: WhatsAppPayload): Promise<WhatsAppSendResult> {
    console.info(
      JSON.stringify({
        tag: "WHATSAPP_MOCK_DISPATCH",
        eventType: payload.eventType,
        to: payload.toE164.replace(/\d(?=\d{4})/g, "*"),
        preview: payload.text.slice(0, 90),
      })
    );
    return { ok: true, provider: "mock", messageId: `mock_${Date.now()}` };
  }

  async healthCheck() {
    return { ok: true, detail: "Mock mode active" };
  }
}

export function getWhatsAppAdapter(): WhatsAppAdapter {
  const provider = getEnv().WHATSAPP_PROVIDER;
  if (provider === "whatsy") return new WhatsyCustomAdapter();
  if (provider === "meta") return new MetaCloudAdapter();
  return new MockWhatsAppAdapter();
}
