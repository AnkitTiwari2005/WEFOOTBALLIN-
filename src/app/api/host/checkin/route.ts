import { NextResponse } from "next/server";
import { z } from "zod";
import { dbQueryOne } from "@/lib/db";
import { getSessionUser } from "@/lib/server/auth";
import { verifyQrPayload } from "@/lib/server/crypto";
import { AppError, mapPostgresError, withApiHandler } from "@/lib/server/errors";

const CheckinSchema = z.object({
  ticketCode: z.string().trim().min(5).max(32),
  gameId: z.string().uuid(),
  qrSig: z.string().optional(),
  collectedInr: z.number().int().min(0).max(50_000).optional().default(0),
  collectedMode: z.enum(["cash", "upi_qr"]).optional(),
});

export const POST = withApiHandler("host.checkin", async (req, { requestId }) => {
  const user = await getSessionUser();
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Host sign-in required for gate check-in.", 401);

  const raw = await req.json().catch(() => null);
  const input = CheckinSchema.parse(raw);

  if (input.qrSig && !verifyQrPayload(input.ticketCode.toUpperCase(), input.gameId, input.qrSig)) {
    throw new AppError("ERR_FORBIDDEN", "QR pass signature is invalid or forged.", 403);
  }

  try {
    const row = await dbQueryOne<{ data: unknown }>(
      `select public.rpc_checkin_slot($1, $2::uuid, $3::uuid, $4::int, $5::text) as data`,
      [input.ticketCode.toUpperCase(), input.gameId, user.id, input.collectedInr, input.collectedMode ?? null]
    );
    return NextResponse.json({ ok: true, requestId, checkin: row?.data });
  } catch (err) {
    throw mapPostgresError(err as { message?: string; code?: string });
  }
});
