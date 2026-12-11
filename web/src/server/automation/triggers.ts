import { istDate } from "@shop/shared";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/server/audit";
import { notify } from "@/server/notify/service";
import { pickAssignee } from "./assign";

export type TriggerEvent = "TRANSFER_DISPATCHED" | "BILL_CREATED";

export interface TriggerPayload {
  /** Unique per event, e.g. the transfer's or bill's id. */
  key: string;
  siteId: string;
  details: string;
  /** For deliveries: who and where, and the cash to collect in rupees. */
  delivery?: { phone: string; address: string; lat: number; lng: number };
  cashDue?: number;
  billExternalId?: string;
}

const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/**
 * Makes one automatic task for each active rule of this event at this site. The same key never makes a
 * second task. Pass `tx` to make the tasks in the caller's transaction. Returns the ids of the runs made.
 */
export async function emit(event: TriggerEvent, payload: TriggerPayload, now: Date, tx?: Prisma.TransactionClient): Promise<string[]> {
  if (!tx) return db.$transaction((inner) => emit(event, payload, now, inner));
  const rules = await tx.triggerRule.findMany({
    where: { event, siteId: payload.siteId, active: true },
    include: { taskType: { select: { steps: true } } },
  });
  const runIds: string[] = [];
  for (const rule of rules) {
    const fresh = await tx.triggeredEvent.createMany({ data: [{ key: `${rule.id}:${payload.key}` }], skipDuplicates: true });
    if (fresh.count === 0) continue;
    const dueAt = new Date(now.getTime() + rule.dueInMinutes * 60_000);
    const assigneeId = await pickAssignee(payload.siteId, now, [], tx);
    const task = await tx.task.create({
      data: {
        taskTypeId: rule.taskTypeId,
        title: rule.title,
        details: payload.details,
        siteId: payload.siteId,
        assignMode: "AUTO",
        repeat: "ONCE",
        startDate: istDate(now),
        deadlineTime: clock.format(dueAt),
        customerPhone: payload.delivery?.phone,
        address: payload.delivery?.address,
        targetLat: payload.delivery?.lat,
        targetLng: payload.delivery?.lng,
        cashDue: payload.cashDue,
        billExternalId: payload.billExternalId,
      },
    });
    const run = await tx.taskRun.create({
      data: {
        taskId: task.id,
        date: istDate(now),
        siteId: payload.siteId,
        assigneeId,
        assignedAt: assigneeId ? now : null,
        tries: assigneeId ? 1 : 0,
        steps: rule.taskType.steps as Prisma.InputJsonArray,
        dueAt,
      },
    });
    if (assigneeId) {
      await notify(assigneeId, {
        kind: "RUN_ASSIGNED",
        title: rule.title,
        body: "Accept it within 15 minutes, or it goes to someone else.",
        runId: run.id,
        dedupeKey: `run-assigned:${run.id}:${assigneeId}`,
      }, tx);
    }
    await audit({ action: "TASK_TRIGGERED", target: run.id }, tx);
    runIds.push(run.id);
  }
  return runIds;
}
