import { istDate } from "@shop/shared";
import { db } from "@/lib/db";

/** Runs for one day (default today, Indian time). Only what another system needs to follow the work. */
export function listRunsForApi(date = istDate(new Date())) {
  return db.taskRun.findMany({
    where: { date },
    orderBy: [{ siteId: "asc" }, { dueAt: "asc" }],
    select: {
      id: true,
      date: true,
      status: true,
      dueAt: true,
      submittedAt: true,
      reviewedAt: true,
      task: { select: { title: true } },
      site: { select: { name: true } },
      assignee: { select: { name: true } },
    },
  });
}

export function listUsersForApi() {
  return db.user.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      role: true,
      active: true,
      billingUserId: true,
      site: { select: { name: true } },
    },
  });
}
