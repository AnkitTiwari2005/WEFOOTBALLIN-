import { NextResponse } from "next/server";
import { dbQueryOne } from "@/lib/db";
import { isDatabaseConfigured, isRazorpayConfigured, isRedisConfigured } from "@/lib/env";
import { getWhatsAppAdapter } from "@/lib/whatsapp/adapter";

export const dynamic = "force-dynamic";

export async function GET() {
  let dbConnected = false;
  if (isDatabaseConfigured()) {
    try {
      const row = await dbQueryOne<{ ok: number }>("select 1 as ok");
      dbConnected = row?.ok === 1;
    } catch {
      dbConnected = false;
    }
  }

  const wa = await getWhatsAppAdapter().healthCheck();
  return NextResponse.json({
    ok: true,
    timestamp: new Date().toISOString(),
    regionHint: process.env.VERCEL_REGION ?? "local",
    services: {
      database: dbConnected,
      razorpay: isRazorpayConfigured(),
      redis: isRedisConfigured(),
      whatsapp: { provider: getWhatsAppAdapter().name, ...wa },
    },
  });
}
