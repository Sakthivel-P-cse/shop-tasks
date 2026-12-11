import { afterAll, beforeEach, expect, it } from "vitest";
import { POST as nonceRunPOST } from "@/app/api/v1/runs/[id]/nonce/route";
import { GET as proofsGET } from "@/app/api/v1/runs/[id]/proofs/route";
import { GET as qrGET } from "@/app/api/v1/sites/[id]/qr/route";
import { POST as uploadPOST } from "@/app/api/v1/files/upload-url/route";
import { db } from "@/lib/db";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, makeUser, request, resetDb, tokenFor } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z");
let org: Awaited<ReturnType<typeof makeOrg>>;
let runId: string;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  const type = await createTaskType(actor(org.admin.user), { name: "Photo job", steps: [{ name: "x", proofs: ["PHOTO"] }] });
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title: "t", details: "", siteId: org.siteA.id, assigneeId: org.staffA.user.id,
    deadlineTime: "23:00", repeat: "ONCE", startToday: true,
  }, now);
  runId = (await db.taskRun.findFirstOrThrow()).id;
});
afterAll(() => db.$disconnect());

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const tokenOf = (u: { user: Parameters<typeof tokenFor>[0]; password: string }) => tokenFor(u.user, u.password);

it("only the assignee can get a one-time code for a run", async () => {
  const mine = await nonceRunPOST(request("POST", "/x", { token: await tokenOf(org.staffA) }), ctx(runId));
  expect(mine.status).toBe(200);
  const other = await nonceRunPOST(request("POST", "/x", { token: await tokenOf(org.staffB) }), ctx(runId));
  expect(other.status).toBe(404);
});

it("only the assignee, on an open run, can upload a proof photo", async () => {
  const body = { kind: "proof", runId, contentType: "image/jpeg", bytes: 1000 };
  const ok = await uploadPOST(request("POST", "/x", { token: await tokenOf(org.staffA), body }));
  expect(ok.status).toBe(200);
  expect((await ok.json()).key).toMatch(new RegExp(`^proof/${org.staffA.user.id}/`));
  const other = await uploadPOST(request("POST", "/x", { token: await tokenOf(org.staffB), body }));
  expect(other.status).toBe(404);
  await db.taskRun.update({ where: { id: runId }, data: { status: "SUBMITTED" } });
  const closed = await uploadPOST(request("POST", "/x", { token: await tokenOf(org.staffA), body }));
  expect(closed.status).toBe(404);
});

it("staff still cannot upload reference photos or voice notes", async () => {
  const body = { kind: "voice", contentType: "audio/webm", bytes: 1000 };
  expect((await uploadPOST(request("POST", "/x", { token: await tokenOf(org.staffA), body }))).status).toBe(403);
});

it("proofs are visible only to auditors of that site", async () => {
  const manager = await proofsGET(request("GET", "/x", { token: await tokenOf(org.managerA) }), ctx(runId));
  expect(manager.status).toBe(200);
  const otherManager = await makeUser({ role: "MANAGER", siteId: org.siteB.id });
  expect((await proofsGET(request("GET", "/x", { token: await tokenOf(otherManager) }), ctx(runId))).status).toBe(404);
  expect((await proofsGET(request("GET", "/x", { token: await tokenOf(org.staffA) }), ctx(runId))).status).toBe(403);
});

it("the shop code is for managers and admins of that site only", async () => {
  expect((await qrGET(request("GET", "/x", { token: await tokenOf(org.managerA) }), ctx(org.siteA.id))).status).toBe(200);
  expect((await qrGET(request("GET", "/x", { token: await tokenOf(org.managerA) }), ctx(org.siteB.id))).status).toBe(404);
  expect((await qrGET(request("GET", "/x", { token: await tokenOf(org.staffA) }), ctx(org.siteA.id))).status).toBe(403);
});

it("a reviewer sees only the latest send after a rejection", async () => {
  const send = async (n: number) => {
    const s = await db.submission.create({ data: { id: `00000000-0000-4000-8000-00000000000${n}`, runId, userId: org.staffA.user.id } });
    await db.proof.create({ data: { runId, submissionId: s.id, step: 0, kind: "NUMBER", number: n, results: {} } });
  };
  await send(1);
  await send(2);
  const res = await proofsGET(request("GET", "/x", { token: await tokenOf(org.managerA) }), ctx(runId));
  expect((await res.json()).proofs).toMatchObject([{ number: 2 }]);
});
