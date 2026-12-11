import { type PublicTriggerRule, type TriggerRuleInput } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";

const onlyAdmin = (actor: AuthUser) => {
  if (actor.role !== "ADMIN") throw new AppError("FORBIDDEN", "Only admins can change automatic tasks");
};

const toView = (r: {
  id: string;
  event: string;
  siteId: string;
  site: { name: string };
  taskTypeId: string;
  taskType: { name: string };
  title: string;
  dueInMinutes: number;
  active: boolean;
}): PublicTriggerRule => ({
  id: r.id,
  event: r.event,
  siteId: r.siteId,
  siteName: r.site.name,
  taskTypeId: r.taskTypeId,
  taskTypeName: r.taskType.name,
  title: r.title,
  dueInMinutes: r.dueInMinutes,
  active: r.active,
});

const include = { site: { select: { name: true } }, taskType: { select: { name: true } } } as const;

export async function listRules(actor: AuthUser): Promise<PublicTriggerRule[]> {
  onlyAdmin(actor);
  return (await db.triggerRule.findMany({ include, orderBy: [{ event: "asc" }, { title: "asc" }] })).map(toView);
}

export async function createRule(actor: AuthUser, input: TriggerRuleInput): Promise<PublicTriggerRule> {
  onlyAdmin(actor);
  const rule = await db.$transaction(async (tx) => {
    const type = await tx.taskType.findFirst({ where: { id: input.taskTypeId, active: true }, select: { id: true } });
    if (!type) throw new AppError("NOT_FOUND", "Task type not found");
    const site = await tx.site.findFirst({ where: { id: input.siteId, active: true }, select: { id: true } });
    if (!site) throw new AppError("NOT_FOUND", "Site not found");
    const created = await tx.triggerRule.create({ data: { ...input, active: input.active ?? true }, include });
    await audit({ actorId: actor.id, action: "TRIGGER_RULE_CREATED", target: created.id }, tx);
    return created;
  });
  return toView(rule);
}

export async function setRuleActive(actor: AuthUser, id: string, active: boolean): Promise<PublicTriggerRule> {
  onlyAdmin(actor);
  const found = await db.triggerRule.findUnique({ where: { id }, select: { id: true } });
  if (!found) throw new AppError("NOT_FOUND", "Rule not found");
  const rule = await db.triggerRule.update({ where: { id }, data: { active }, include });
  await audit({ actorId: actor.id, action: active ? "TRIGGER_RULE_ON" : "TRIGGER_RULE_OFF", target: id });
  return toView(rule);
}
