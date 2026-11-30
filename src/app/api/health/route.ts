import { NextResponse } from "next/server";
import { isRazorpayConfigured, isRedisConfigured, isSupabaseConfigured } from "@/lib/env";
import { getWhatsAppAdapter } from "@/lib/whatsapp/adapter";

export const dynamic = "force-dynamic";

export async function GET() {
  const wa = await getWhatsAppAdapter().healthCheck();
  return NextResponse.json({
    ok: true,
    timestamp: new Date().toISOString(),
    regionHint: process.env.VERCEL_REGION ?? "local",
    services: {
      supabase: isSupabaseConfigured(),
      razorpay: isRazorpayConfigured(),
      redis: isRedisConfigured(),
      whatsapp: { provider: getWhatsAppAdapter().name, ...wa },
    },
  });
}
