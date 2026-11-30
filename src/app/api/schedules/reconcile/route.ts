import { handleSchedule } from "@vercel/schedules";
import { runScheduledReconciliation } from "@/lib/server/reconcile";

export const dynamic = "force-dynamic";

export const POST = handleSchedule(async (metadata) => {
  const result = await runScheduledReconciliation();
  console.info(
    JSON.stringify({
      event: "schedule.reconcile.completed",
      scheduleName: metadata.name,
      executionId: metadata.executionId,
      scheduledAt: metadata.scheduledAt.toISOString(),
      ...result,
    })
  );
});
