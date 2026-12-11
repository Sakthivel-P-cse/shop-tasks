import { istDate } from "@shop/shared";
import { db } from "@/lib/db";
import { notifySupervisors } from "@/server/notify/service";

export async function markOverdue(now: Date): Promise<void> {
  const late = await db.taskRun.findMany({
    where: { status: { in: ["PENDING", "IN_PROGRESS"] }, dueAt: { lte: now } },
    include: { task: { select: { title: true } }, assignee: { select: { name: true, role: true } } },
    take: 500,
  });
  for (const run of late) {
    const { count } = await db.taskRun.updateMany({
      where: { id: run.id, status: { in: ["PENDING", "IN_PROGRESS"] } },
      data: { status: "OVERDUE" },
    });
    if (!count) continue;
    await notifySupervisors({ siteId: run.siteId, personRole: run.assignee?.role ?? "STAFF", date: istDate(now) }, {
      kind: "OVERDUE",
      title: "Task overdue",
      body: `${run.task.title} (${run.assignee?.name ?? "unclaimed"}) was not done in time.`,
      runId: run.id,
      dedupeKey: `overdue:${run.id}:${run.dueAt.toISOString()}`,
      createdAt: now,
    });
  }
}
