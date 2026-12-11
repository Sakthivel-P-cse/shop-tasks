import { istDate } from "@shop/shared";
import { db } from "@/lib/db";
import { notify, notifySiteManagers } from "@/server/notify/service";
import { MAX_TRIES, pickAssignee } from "@/server/automation/assign";
import { OPEN_RUN_STATUSES } from "@/server/tasks/repo";

/** Gives automatic tasks to someone. A task nobody can take waits; managers are told once. */
export async function assignWaitingRuns(now: Date): Promise<void> {
  const waiting = await db.taskRun.findMany({
    where: {
      assigneeId: null,
      status: { in: OPEN_RUN_STATUSES },
      date: { lte: istDate(now) },
      tries: { lt: MAX_TRIES },
      task: { assignMode: "AUTO" },
    },
    select: { id: true, siteId: true },
  });
  for (const run of waiting) {
    const person = await pickAssignee(run.siteId, now);
    if (!person) {
      await notifySiteManagers(run.siteId, {
        kind: "NO_ASSIGNEE",
        title: "No one is free for a task",
        body: "An automatic task has no one checked in to take it. It will go to the first person who checks in.",
        runId: run.id,
        dedupeKey: `no-assignee:${run.id}`,
      });
      continue;
    }
    const { count } = await db.taskRun.updateMany({
      where: { id: run.id, assigneeId: null, status: { in: OPEN_RUN_STATUSES } },
      data: { assigneeId: person, assignedAt: now, acceptedAt: null, tries: { increment: 1 } },
    });
    if (count) {
      await notify(person, {
        kind: "RUN_ASSIGNED",
        title: "New task for you",
        body: "Accept it within 15 minutes, or it goes to someone else.",
        runId: run.id,
        dedupeKey: `run-assigned:${run.id}:${person}`,
      });
    }
  }
}
