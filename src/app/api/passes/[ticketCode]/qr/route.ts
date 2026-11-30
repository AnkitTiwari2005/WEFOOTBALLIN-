import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { getEnv, isSupabaseConfigured } from "@/lib/env";
import { signQrPayload } from "@/lib/server/crypto";
import { AppError, withApiHandler } from "@/lib/server/errors";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export const GET = withApiHandler("passes.qr", async (_req, { params }) => {
  const ticketCode = params?.ticketCode?.trim().toUpperCase();
  if (!ticketCode) {
    throw new AppError("ERR_VALIDATION", "Ticket code is required.", 400);
  }

  let qrPayload = `${getEnv().NEXT_PUBLIC_APP_URL}/passes/${ticketCode}`;

  if (isSupabaseConfigured()) {
    const db = getSupabaseAdmin();
    const { data: booking } = await db
      .from("bookings")
      .select("ticket_code, game_id, qr_hmac, status")
      .eq("ticket_code", ticketCode)
      .maybeSingle();

    if (!booking) {
      throw new AppError("ERR_NOT_FOUND", "Match pass not found.", 404);
    }

    const sig = booking.qr_hmac || signQrPayload(booking.ticket_code, booking.game_id);
    qrPayload = `${getEnv().NEXT_PUBLIC_APP_URL}/verify?code=${encodeURIComponent(booking.ticket_code)}&g=${encodeURIComponent(booking.game_id)}&s=${encodeURIComponent(sig)}`;
  }

  const svg = await QRCode.toString(qrPayload, {
    type: "svg",
    margin: 1,
    color: { dark: "#080b09", light: "#F2EEE3" },
    width: 240,
  });

  return new NextResponse(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "private, max-age=300",
    },
  });
});
