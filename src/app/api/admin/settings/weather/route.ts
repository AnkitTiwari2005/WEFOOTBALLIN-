import { NextResponse } from "next/server";
import { z } from "zod";
import { getDbPool } from "@/lib/db";
import { getSessionUser } from "@/lib/server/auth";
import { AppError, withApiHandler } from "@/lib/server/errors";

const WeatherSchema = z.object({
  state: z.enum(["dry", "rain_watch", "monsoon_hold"]),
  label: z.string().trim().min(3).max(60),
  alertBanner: z.string().trim().max(240).nullable().optional(),
});

export const POST = withApiHandler("admin.settings.weather", async (req, { requestId }) => {
  const user = await getSessionUser();
  if (!user) throw new AppError("ERR_UNAUTHORIZED", "Ops admin login required.", 401);
  if (user.role !== "ops_admin") throw new AppError("ERR_FORBIDDEN", "Ops admin role required.", 403);

  const raw = await req.json().catch(() => null);
  const input = WeatherSchema.parse(raw);

  const value = {
    state: input.state,
    label: input.label,
    alertBanner: input.alertBanner?.trim() ? input.alertBanner.trim() : null,
  };

  await getDbPool().query(
    `insert into public.platform_settings (key, value, updated_at)
     values ('pitch_weather_status', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify(value)]
  );

  return NextResponse.json({ ok: true, requestId, weatherStatus: value });
});
