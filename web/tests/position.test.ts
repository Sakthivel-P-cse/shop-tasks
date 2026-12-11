import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deleteOldFiles } from "@/server/jobs/retention";
import { latestPosition, postPosition } from "@/server/delivery/position";
import { submitStep } from "@/server/proof/submit";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z");
const reading = { lat: 13.0, lng: 80.0, accuracyM: 8 };
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const staff = () => actor(org.staffA.user);

async function makeRun(trackLocation: boolean) {
  const type = await createTaskType(actor(org.admin.user), {
    name: `Route ${randomUUID()}`,
    trackLocation,
    steps: [
      { name: "Pick up", proofs: ["CHECK"] },
      { name: "Drop", proofs: ["CHECK"] },
    ],
  });
  const title = `Trip ${randomUUID()}`;
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title, details: "", siteId: org.siteA.id, assigneeId: org.staffA.user.id,
    deadlineTime: "23:00", repeat: "ONCE", startToday: true,
  }, now);
  return db.taskRun.findFirstOrThrow({ where: { task: { title } } });
}

const startRun = (runId: string) =>
  submitStep(staff(), runId, 0, { submissionId: randomUUID(), evidence: [] }, now);

it("only the assignee's run that is in progress takes positions", async () => {
  const run = await makeRun(true);
  await expect(postPosition(staff(), run.id, reading, now)).rejects.toMatchObject({ code: "CONFLICT" });
  await startRun(run.id);
  await postPosition(staff(), run.id, reading, now);
  const colleague = await makeUser({ siteId: org.siteA.id });
  await expect(postPosition(actor(colleague.user), run.id, reading, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(postPosition(actor(org.staffB.user), run.id, reading, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
});

it("a task type that does not track location takes no positions", async () => {
  const run = await makeRun(false);
  await startRun(run.id);
  await expect(postPosition(staff(), run.id, reading, now)).rejects.toMatchObject({ code: "VALIDATION" });
});

it("a finished delivery takes no more positions", async () => {
  const run = await makeRun(true);
  await startRun(run.id);
  await submitStep(staff(), run.id, 1, { submissionId: randomUUID(), evidence: [] }, now);
  await expect(postPosition(staff(), run.id, reading, now)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("the site's manager sees the latest point; another site's manager does not", async () => {
  const run = await makeRun(true);
  await startRun(run.id);
  await postPosition(staff(), run.id, { ...reading, lat: 13.1 }, new Date(now.getTime() + 30_000));
  await postPosition(staff(), run.id, reading, now);
  expect((await latestPosition(actor(org.managerA.user), run.id))?.lat).toBe(13.1);
  const otherManager = await makeUser({ role: "MANAGER", siteId: org.siteB.id });
  await expect(latestPosition(actor(otherManager.user), run.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(latestPosition(staff(), run.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("positions older than seven days are deleted", async () => {
  const run = await makeRun(true);
  await startRun(run.id);
  const day = 86_400_000;
  await postPosition(staff(), run.id, reading, new Date(now.getTime() - 8 * day));
  await postPosition(staff(), run.id, reading, new Date(now.getTime() - 6 * day));
  await deleteOldFiles(now);
  expect(await db.position.count({ where: { runId: run.id } })).toBe(1);
});
