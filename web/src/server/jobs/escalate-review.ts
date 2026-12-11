import { db } from "@/lib/db";
import { audit } from "@/server/audit";
import { notify } from "@/server/notify/service";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function escalateReview(now: Date): Promise<void> {
  const overdue = { status: "SUBMITTED", escalatedAt: null, submittedAt: { lt: new Date(now.getTime() - DAY_MS) } } as const;
  const runs = await db.taskRun.findMany({ where: overdue, select: { id: true, submittedAt: true } });

  for (const { id, submittedAt } of runs) {
    await db.$transaction(async (tx) => {
      const { count } = await tx.taskRun.updateMany({
        where: { ...overdue, id, submittedAt: { ...overdue.submittedAt, equals: submittedAt } },
        data: { escalatedAt: now },
      });
      if (!count) return;

      const admins = await tx.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true } });
      for (const admin of admins) {
        await notify(admin.id, {
          kind: "RUN_REVIEW_ESCALATED",
          title: "Task review overdue",
          body: "A submitted task has been waiting for review for more than 24 hours.",
          runId: id,
          dedupeKey: `review-escalated:${id}:${submittedAt?.toISOString()}:${admin.id}`,
        }, tx);
      }
      await audit({ action: "RUN_REVIEW_ESCALATED", target: id }, tx);
    });
  }
}
