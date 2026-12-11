import { istDate, reminderSlot, REMINDER_LEAD_MIN } from "@shop/shared";
import { db } from "@/lib/db";
import { isOnLeave } from "@/server/leave/service";
import { notify, notifySupervisors } from "@/server/notify/service";

const timeInIndia = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });

export async function sendReminders(now: Date): Promise<void> {
  const runs = await db.taskRun.findMany({
    where: {
      status: { in: ["PENDING", "IN_PROGRESS"] },
      dueAt: { gt: now, lte: new Date(now.getTime() + REMINDER_LEAD_MIN * 60_000) },
    },
    include: { task: { select: { title: true } }, assignee: { select: { id: true, name: true, role: true, active: true } } },
  });
  const today = istDate(now);

  for (const run of runs) {
    const slot = reminderSlot(run.dueAt, now);
    if (slot === null) continue;
    const due = timeInIndia.format(run.dueAt);
    const { assignee } = run;
    const tellSupervisors = (kind: string, body: string, key: string) =>
      notifySupervisors({ siteId: run.siteId, personRole: assignee?.role ?? "STAFF", date: today }, {
        kind, title: run.task.title, body, runId: run.id, dedupeKey: key, createdAt: now,
      });

    if (!assignee?.active) {
      await tellSupervisors("UNCLAIMED", `Nobody has taken this task. It is due at ${due}.`, `unclaimed:${run.id}`);
      continue;
    }
    if (await isOnLeave(assignee.id, today)) continue;
    // Alarms only reach people at work; otherwise their manager should know.
    const shift = await db.shift.findUnique({ where: { userId_date: { userId: assignee.id, date: today } } });
    if (!shift || shift.checkOutAt) {
      await tellSupervisors("NOT_AT_WORK", `${assignee.name} is not checked in. Due at ${due}.`, `not-at-work:${run.id}`);
      continue;
    }
    await notify(assignee.id, {
      kind: slot === 0 ? "REMINDER" : "REMINDER_URGENT",
      title: slot === 0 ? "Task due soon" : "Urgent: task not done",
      body: `${run.task.title} is due at ${due}.`,
      runId: run.id,
      dedupeKey: `reminder:${run.id}:${slot}`,
      createdAt: now,
    });
  }
}
