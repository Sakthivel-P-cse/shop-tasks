import { db } from "@/lib/db";
import { MAX_TRIES, pickAssignee } from "@/server/automation/assign";
import { notify, notifySiteManagers } from "@/server/notify/service";
import { OPEN_RUN_STATUSES } from "@/server/tasks/repo";

const ACCEPT_WITHIN_MS = 15 * 60_000;

/**
 * An automatic task not accepted within 15 minutes goes to the next free person.
 * After MAX_TRIES people, the manager gets it. The compare-and-swap on acceptedAt means an accept that lands at the same moment wins.
 */
export async function reassignIgnored(now: Date): Promise<void> {
  const stale = await db.taskRun.findMany({
    where: {
      assigneeId: { not: null },
      acceptedAt: null,
      assignedAt: { lte: new Date(now.getTime() - ACCEPT_WITHIN_MS) },
      status: { in: OPEN_RUN_STATUSES },
      task: { assignMode: "AUTO" },
    },
    select: { id: true, siteId: true, assigneeId: true, assignedAt: true, tries: true },
  });
  // Stock receiving is done on the Transfers screen, where there is no Accept button, and anyone there can count.
  const receiving = new Set(
    (await db.transfer.findMany({ where: { receiveRunId: { in: stale.map((r) => r.id) } }, select: { receiveRunId: true } })).map(
      (t) => t.receiveRunId,
    ),
  );
  for (const run of stale) {
    if (receiving.has(run.id)) continue;
    if (!run.assigneeId || !run.assignedAt) continue;
    const guard = { id: run.id, assigneeId: run.assigneeId, acceptedAt: null, assignedAt: run.assignedAt, status: { in: OPEN_RUN_STATUSES } };
    const next = run.tries < MAX_TRIES ? await pickAssignee(run.siteId, now, [run.assigneeId]) : null;
    if (next) {
      const { count } = await db.taskRun.updateMany({
        where: guard,
        data: { assigneeId: next, assignedAt: now, tries: { increment: 1 } },
      });
      if (count) {
        await notify(next, {
          kind: "RUN_ASSIGNED",
          title: "New task for you",
          body: "Accept it within 15 minutes, or it goes to someone else.",
          runId: run.id,
          dedupeKey: `run-assigned:${run.id}:${next}`,
        });
      }
      continue;
    }
    const { count } = await db.taskRun.updateMany({ where: guard, data: { assigneeId: null, assignedAt: null } });
    if (count) {
      await notifySiteManagers(run.siteId, {
        kind: "NOT_ACCEPTED",
        title: "A task was not accepted",
        body: "Nobody accepted an automatic task in time. It needs you to give it to someone.",
        runId: run.id,
        dedupeKey: `not-accepted:${run.id}`,
      });
    }
  }
}
