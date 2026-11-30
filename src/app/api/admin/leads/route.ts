import { NextResponse } from "next/server";
import { z } from "zod";
import { dbQuery, getDbPool } from "@/lib/db";
import { getSessionUser } from "@/lib/server/auth";
import { AppError, withApiHandler } from "@/lib/server/errors";

export const dynamic = "force-dynamic";

const UpdateLeadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("host_inquiry"),
    id: z.string().uuid(),
    status: z.enum(["NEW", "CONTACTED", "QUOTED", "DEPOSIT_PAID", "CONVERTED", "CLOSED"]),
    opsNotes: z.string().trim().max(300).optional(),
  }),
  z.object({
    kind: z.literal("tournament_entry"),
    id: z.string().uuid(),
    status: z.enum(["PENDING", "APPROVED", "PAID", "WAITLISTED"]),
  }),
]);

export const GET = withApiHandler("admin.leads.list", async (_req, { requestId }) => {
  const user = await getSessionUser();
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Ops admin login required.", 401);
  if (user.role !== "ops_admin") throw new AppError("ERR_FORBIDDEN", "Ops admin role required.", 403);

  const [inquiries, tournamentEntries] = await Promise.all([
    dbQuery<{
      id: string;
      captain_name: string;
      captain_phone_e164: string;
      zone: string;
      format: string;
      duration_mins: number;
      preferred_date: string;
      preferred_time_window: string;
      need_community_fill: boolean;
      estimated_total_inr: number;
      estimated_per_player_inr: number;
      status: string;
      converted_game_id: string | null;
      ops_notes: string | null;
      created_at: string;
    }>(
      `select id, captain_name, captain_phone_e164, zone, format, duration_mins,
              preferred_date::text as preferred_date, preferred_time_window,
              need_community_fill, estimated_total_inr, estimated_per_player_inr,
              status, converted_game_id, ops_notes, created_at
         from public.host_inquiries
        order by created_at desc
        limit 40`
    ),
    dbQuery<{
      id: string;
      tournament_id: string;
      tournament_name: string;
      entry_type: string;
      team_name: string | null;
      captain_phone_e164: string;
      captain_email: string | null;
      company_name: string | null;
      gstin: string | null;
      preferred_pos: string | null;
      status: string;
      created_at: string;
    }>(
      `select te.id, te.tournament_id, t.name as tournament_name, te.entry_type, te.team_name,
              te.captain_phone_e164, te.captain_email, te.company_name, te.gstin,
              te.preferred_pos, te.status, te.created_at
         from public.tournament_entries te
         join public.tournaments t on t.id = te.tournament_id
        order by te.created_at desc
        limit 40`
    ),
  ]);

  return NextResponse.json({
    ok: true,
    requestId,
    inquiries,
    tournamentEntries,
  });
});

export const PATCH = withApiHandler("admin.leads.update", async (req, { requestId }) => {
  const user = await getSessionUser();
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Ops admin login required.", 401);
  if (user.role !== "ops_admin") throw new AppError("ERR_FORBIDDEN", "Ops admin role required.", 403);

  const raw = await req.json().catch(() => null);
  const input = UpdateLeadSchema.parse(raw);
  const pool = getDbPool();

  if (input.kind === "host_inquiry") {
    await pool.query(
      `update public.host_inquiries
          set status = $2,
              ops_notes = coalesce($3, ops_notes)
        where id = $1::uuid`,
      [input.id, input.status, input.opsNotes ?? null]
    );
  } else {
    await pool.query(
      `update public.tournament_entries
          set status = $2
        where id = $1::uuid`,
      [input.id, input.status]
    );
  }

  return NextResponse.json({ ok: true, requestId });
});
