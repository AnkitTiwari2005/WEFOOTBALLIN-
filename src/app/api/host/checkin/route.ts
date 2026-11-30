import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyQrPayload } from "@/lib/server/crypto";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseServer } from "@/lib/supabase/server";

const CheckinSchema = z.object({
  ticketCode: z.string().trim().min(5).max(32),
  gameId: z.string().uuid(),
  qrSig: z.string().optional(),
  collectedInr: z.number().int().min(0).max(50_000).optional().default(0),
  collectedMode: z.enum(["cash", "upi_qr"]).optional(),
});

export const POST = withApiHandler("host.checkin", async (req, { requestId }) => {
  const ssr = getSupabaseServer();
  const authRes = ssr ? await ssr.auth.getUser() : { data: { user: null } };
  const user = authRes.data.user;
  if (!user) {
    throw new AppError("ERR_UNAUTHORIZED", "Host sign-in required for gate check-in.", 401);
  }

  const raw = await req.json().catch(() => null);
  const input = CheckinSchema.parse(raw);

  if (input.qrSig && !verifyQrPayload(input.ticketCode.toUpperCase(), input.gameId, input.qrSig)) {
    throw new AppError("ERR_FORBIDDEN", "QR pass signature is invalid or forged.", 403);
  }

  const db = getSupabaseAdmin();
  const { data, error } = await db.rpc("rpc_checkin_slot", {
    p_ticket_code: input.ticketCode.toUpperCase(),
    p_game_id: input.gameId,
    p_actor_id: user.id,
    p_collected_inr: input.collectedInr,
    p_collected_mode: input.collectedMode ?? null,
  });

  if (error) {
    throw mapPostgresError(error);
  }

  return NextResponse.json({ ok: true, requestId, checkin: data });
});
