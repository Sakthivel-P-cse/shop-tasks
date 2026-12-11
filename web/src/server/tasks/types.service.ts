import type { PublicTaskType, TaskTypeCreate, TaskTypeUpdate } from "@shop/shared";
import type { TaskType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isPrismaError } from "@/lib/prisma-errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { requireAdmin } from "@/server/auth/require";

function toPublicTaskType(type: TaskType): PublicTaskType {
  return { ...type, steps: type.steps as PublicTaskType["steps"] };
}

async function uniqueName<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (e) {
    if (isPrismaError(e, "P2002")) throw new AppError("CONFLICT", "A task type with this name already exists");
    throw e;
  }
}

export async function listTaskTypes(actor: AuthUser): Promise<PublicTaskType[]> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "You are not allowed to do this");
  return (await db.taskType.findMany({ orderBy: { name: "asc" } })).map(toPublicTaskType);
}

export async function createTaskType(actor: AuthUser, input: TaskTypeCreate): Promise<PublicTaskType> {
  requireAdmin(actor);
  return uniqueName(() => db.$transaction(async (tx) => {
    const type = await tx.taskType.create({ data: input });
    await audit({ actorId: actor.id, action: "TASK_TYPE_CREATED", target: type.id }, tx);
    return toPublicTaskType(type);
  }));
}

export async function updateTaskType(actor: AuthUser, id: string, input: TaskTypeUpdate): Promise<PublicTaskType> {
  requireAdmin(actor);
  return uniqueName(() => db.$transaction(async (tx) => {
    if (!(await tx.taskType.findUnique({ where: { id }, select: { id: true } }))) {
      throw new AppError("NOT_FOUND", "Task type not found");
    }
    const type = await tx.taskType.update({ where: { id }, data: input });
    await audit({ actorId: actor.id, action: "TASK_TYPE_UPDATED", target: type.id }, tx);
    return toPublicTaskType(type);
  }));
}
