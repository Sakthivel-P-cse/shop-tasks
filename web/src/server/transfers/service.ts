import { istDate, istDateTime, type TransferCreate, type TransferReceive, type TransferView } from "@shop/shared";
import type { Prisma, Transfer } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { notifySiteManagers } from "@/server/notify/service";
import { emit } from "@/server/automation/triggers";
import { OPEN_RUN_STATUSES } from "@/server/tasks/repo";

type Tx = Prisma.TransactionClient;

/** The task type the transfer's runs use. Created on first use, so nothing depends on the seed. */
async function stockType(tx: Tx, name: string, step: string) {
  return tx.taskType.upsert({
    where: { name },
    update: {},
    create: { name, steps: [{ name: step, proofs: ["CHECK"] }] },
    select: { id: true, steps: true },
  });
}

/** The godown's dispatch: writes the items and makes the dispatch run for the sender to submit. */
export async function createTransfer(actor: AuthUser, input: TransferCreate, now: Date): Promise<Transfer> {
  if (!actor.siteId) throw new AppError("FORBIDDEN", "Only site staff can send stock");
  const fromSiteId = actor.siteId;
  const today = istDate(now);
  return db.$transaction(async (tx) => {
    const to = await tx.site.findFirst({ where: { id: input.toSiteId, active: true, NOT: { id: fromSiteId } }, select: { id: true, name: true } });
    if (!to) throw new AppError("NOT_FOUND", "Site not found");
    const type = await stockType(tx, "Dispatch stock", "Hand over the items");
    const transfer = await tx.transfer.create({
      data: { fromSiteId, toSiteId: to.id, createdById: actor.id, items: { create: input.items } },
    });
    const task = await tx.task.create({
      data: {
        taskTypeId: type.id,
        title: `Dispatch to ${to.name}`,
        siteId: fromSiteId,
        assigneeId: actor.id,
        createdById: actor.id,
        deadlineTime: "23:59",
        repeat: "ONCE",
        startDate: today,
      },
    });
    const run = await tx.taskRun.create({
      data: {
        taskId: task.id,
        date: today,
        siteId: fromSiteId,
        assigneeId: actor.id,
        steps: type.steps as Prisma.InputJsonArray,
        dueAt: istDateTime(today, "23:59"),
      },
    });
    const created = await tx.transfer.update({ where: { id: transfer.id }, data: { dispatchRunId: run.id } });
    await audit({ actorId: actor.id, action: "TRANSFER_CREATED", target: created.id }, tx);
    return created;
  });
}

/**
 * Called inside the transaction that submits a run. When it is a dispatch run, the transfer is
 * dispatched and the receiving site gets its task through the TRANSFER_DISPATCHED trigger rules.
 */
export async function onRunSubmitted(tx: Tx, runId: string, now: Date): Promise<void> {
  const transfer = await tx.transfer.findUnique({ where: { dispatchRunId: runId } });
  if (!transfer || transfer.status !== "PENDING") return;
  await tx.transfer.update({ where: { id: transfer.id }, data: { status: "DISPATCHED" } });
  const from = await tx.site.findUniqueOrThrow({ where: { id: transfer.fromSiteId }, select: { name: true } });
  const [receiveRunId] = await emit(
    "TRANSFER_DISPATCHED",
    { key: transfer.id, siteId: transfer.toSiteId, details: `From ${from.name}` },
    now,
    tx,
  );
  if (receiveRunId) await tx.transfer.update({ where: { id: transfer.id }, data: { receiveRunId } });
}

const mayCancel = (actor: AuthUser, fromSiteId: string): boolean =>
  actor.role === "ADMIN" || (actor.role === "MANAGER" && actor.siteId === fromSiteId);

async function viewOf(actor: AuthUser, transfer: Transfer & { items: { code: string; name: string; sent: number; received: number | null }[]; fromSite: { name: string }; toSite: { name: string } }): Promise<TransferView> {
  // Whoever may do the counting counts blind. Admins and the sending site see what was sent;
  // the receiving manager sees it only once the count is in.
  const counted = transfer.status === "RECEIVED" || transfer.status === "MISMATCH";
  const seesSent =
    actor.role === "ADMIN" || actor.siteId === transfer.fromSiteId || (actor.role === "MANAGER" && counted);
  return {
    id: transfer.id,
    fromSite: transfer.fromSite.name,
    toSite: transfer.toSite.name,
    status: transfer.status,
    canCancel: transfer.status === "PENDING" && mayCancel(actor, transfer.fromSiteId),
    createdAt: transfer.createdAt.toISOString(),
    items: transfer.items.map(({ code, name, sent, received }) => ({ code, name, received, ...(seesSent ? { sent } : {}) })),
  };
}

const withNames = { items: { orderBy: { code: "asc" as const } }, fromSite: { select: { name: true } }, toSite: { select: { name: true } } };

export async function listTransfers(actor: AuthUser): Promise<TransferView[]> {
  const where: Prisma.TransferWhereInput =
    actor.role === "ADMIN" ? {} : { OR: [{ fromSiteId: actor.siteId ?? "none" }, { toSiteId: actor.siteId ?? "none" }] };
  const rows = await db.transfer.findMany({ where, include: withNames, orderBy: { createdAt: "desc" }, take: 50 });
  return Promise.all(rows.map((row) => viewOf(actor, row)));
}

/** The receiving shop counts the items. Only the first count is kept. */
export async function receiveTransfer(actor: AuthUser, id: string, counts: TransferReceive["items"], now: Date): Promise<TransferView> {
  return db.$transaction(async (tx) => {
    const transfer = actor.siteId
      ? await tx.transfer.findFirst({ where: { id, toSiteId: actor.siteId }, include: { items: true } })
      : null;
    if (!transfer) throw new AppError("NOT_FOUND", "Transfer not found");
    if (transfer.status === "PENDING") throw new AppError("CONFLICT", "The dispatch is not finished yet");
    if (transfer.status === "CANCELLED") throw new AppError("CONFLICT", "This transfer was cancelled");
    if (transfer.status !== "DISPATCHED") throw new AppError("CONFLICT", "This transfer was already received");

    const given = new Map(counts.map((c) => [c.code, c.received]));
    const pairs = transfer.items.map((item) => {
      const received = given.get(item.code);
      if (received === undefined) throw new AppError("VALIDATION", `Count ${item.name}`);
      return { id: item.id, sent: item.sent, received };
    });
    if (counts.length !== transfer.items.length) throw new AppError("VALIDATION", "Count each item once");

    const mismatch = pairs.some((p) => p.received !== p.sent);
    const { count } = await tx.transfer.updateMany({
      where: { id, status: "DISPATCHED" },
      data: { status: mismatch ? "MISMATCH" : "RECEIVED", receivedById: actor.id, receivedAt: now },
    });
    if (count === 0) throw new AppError("CONFLICT", "This transfer was already received");
    for (const p of pairs) await tx.transferItem.update({ where: { id: p.id }, data: { received: p.received } });

    if (transfer.receiveRunId) {
      const { count: runs } = await tx.taskRun.updateMany({
        where: { id: transfer.receiveRunId, status: { in: OPEN_RUN_STATUSES } },
        data: { status: "SUBMITTED", assigneeId: actor.id, submittedAt: now, stepsDone: 1 },
      });
      if (runs === 0) throw new AppError("CONFLICT", "This transfer's task was already handled");
    }
    await audit({ actorId: actor.id, action: mismatch ? "TRANSFER_MISMATCH" : "TRANSFER_RECEIVED", target: id }, tx);
    if (mismatch) await tellAboutMismatch(tx, transfer.id, transfer.fromSiteId, transfer.toSiteId);

    const updated = await tx.transfer.findUniqueOrThrow({ where: { id }, include: withNames });
    return viewOf(actor, updated);
  });
}

/** For a dispatch that will never happen. Once the stock has left, it has to be counted instead. */
export async function cancelTransfer(actor: AuthUser, id: string): Promise<TransferView> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "Only managers and admins can cancel a transfer");
  return db.$transaction(async (tx) => {
    const transfer = await tx.transfer.findUnique({ where: { id } });
    if (!transfer || !mayCancel(actor, transfer.fromSiteId)) throw new AppError("NOT_FOUND", "Transfer not found");
    const gone = new AppError("CONFLICT", "Only a transfer that has not been dispatched can be cancelled");
    // The run first, then the transfer: the same order as a dispatch submitted at the same moment, so one of them wins cleanly.
    if (transfer.dispatchRunId) {
      await tx.taskRun.updateMany({
        where: { id: transfer.dispatchRunId, status: { in: OPEN_RUN_STATUSES } },
        data: { status: "EXCUSED", reason: "Transfer cancelled" },
      });
    }
    const { count } = await tx.transfer.updateMany({ where: { id, status: "PENDING" }, data: { status: "CANCELLED" } });
    if (count === 0) throw gone;
    await audit({ actorId: actor.id, action: "TRANSFER_CANCELLED", target: id }, tx);
    return viewOf(actor, await tx.transfer.findUniqueOrThrow({ where: { id }, include: withNames }));
  });
}

/** Admins and both sites' managers hear about a short or wrong count. The receiving staff do not. */
async function tellAboutMismatch(tx: Tx, id: string, fromSiteId: string, toSiteId: string): Promise<void> {
  const notification = {
    kind: "TRANSFER_MISMATCH",
    title: "Stock count does not match",
    body: "A transfer was counted differently from what was sent. Check it in the transfers list.",
    dedupeKey: `transfer-mismatch:${id}`,
  };
  await notifySiteManagers(fromSiteId, notification, tx);
  await notifySiteManagers(toSiteId, notification, tx);
  const admins = await tx.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true } });
  await tx.notification.createMany({
    data: admins.map(({ id: userId }) => ({ ...notification, userId, dedupeKey: `${notification.dedupeKey}:${userId}` })),
    skipDuplicates: true,
  });
}

/**
 * A transfer moves only when its dispatch is submitted and its receive task is counted,
 * so neither run can be failed, excused or sent back before then.
 */
// ponytail: transfers cannot be cancelled; add that if a dispatch can truly never happen.
export async function refuseIfTransferNeedsRun(runId: string): Promise<void> {
  const transfer = await db.transfer.findFirst({
    where: { OR: [{ receiveRunId: runId }, { dispatchRunId: runId, status: "PENDING" }] },
    select: { receiveRunId: true },
  });
  if (!transfer) return;
  throw new AppError(
    "CONFLICT",
    transfer.receiveRunId === runId ? "Count this stock on the transfers screen" : "The stock transfer is waiting for this dispatch",
  );
}
