# Phase 2: Tasks, Audit and Leave — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Before executing, check consumed names against `main`; earlier phases may have changed them.
> **Read `conventions.md` first** — it lists the names that exist in the code.

**Goal:** Admins define task types and assign tasks; staff submit them; managers audit them; leave is handled.

**Architecture:** New `tasks`, `leave`, `notify`, `storage` and `jobs` modules in the Phase 1 app. One idempotent `tick()` does all timed work.

**Tech Stack:** Phase 1 stack, `@aws-sdk/client-s3` + `s3-request-presigner`, MinIO (Docker), `expo-audio`.

**Spec:** `docs/superpowers/specs/2026-12-10-shop-tasks-design.md` §4, §10, §19

## Global Constraints

- All Phase 1 constraints apply.
- Day boundary is midnight `Asia/Kolkata`. Never derive a date from UTC.
- New tasks start the next day unless `startToday` is true.
- Nobody audits their own task. Unreviewed after 24 hours → escalate to admin.
- Voice notes: max 2 minutes, max 3 MB. Reference photos: max 5 MB. Files are private; signed URLs live 5 minutes.
- In this phase only the `CHECK` proof can be submitted. Other proof kinds arrive in Phase 3.

**Consumes (Phase 1):** `requireUser`, `AuthUser`, `route`, `parseBody`, `AppError`, `audit`, `db`, `env`; test helpers `resetDb`, `makeUser`, `request`, `tokenFor`.

## Review Focus

1. A task created at 00:30 IST (19:00 UTC the day before) lands on the correct Indian date. *Task 1.*
2. Two staff claim the same open task at once → exactly one wins. *Task 4.*
3. The scheduler runs twice in the same minute → no duplicate runs or notifications. *Task 5.*
4. A manager approves their own task, or one from another site → refused. *Task 6.*
5. A task assigned to someone on leave → no run for them; manager is told to reassign. *Task 7.*

---

### Task 1: Indian-time helpers

**Files:** `shared/src/time.ts`, `shared/tests/time.test.ts`
**Produces:** `istDate(at: Date): string` (`YYYY-MM-DD`), `istDateTime(date: string, hhmm: string): Date`, `addDays(date: string, n: number): string`.

- [ ] Write failing test, run, implement, run, commit `feat: add IST date helpers`.

```ts
expect(istDate(new Date("2026-01-01T19:00:00Z"))).toBe("2026-01-02");
expect(istDate(new Date("2026-01-01T18:29:59Z"))).toBe("2026-01-01");
expect(istDateTime("2026-01-02", "23:00").toISOString()).toBe("2026-01-02T17:30:00.000Z");
expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
```

### Task 2: File storage

**Files:** `web/src/server/storage/{storage,s3}.ts`, `docker-compose.yml` (add `minio` and bucket creation), `.env.example` (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION`), `web/tests/storage.test.ts`
**Produces:** `interface Storage { uploadUrl(key: string, contentType: string, bytes: number): Promise<string>; downloadUrl(key: string): Promise<string>; delete(key: string): Promise<void> }`, `storage: Storage`, `newFileKey(kind: "reference" | "voice" | "proof", ownerId: string): string`.
**Also:** `api/v1/files/upload-url/route.ts` — body `{ kind: "reference" | "voice", contentType, bytes }`, returns `{ key, url }`. Admin and manager only.
**Rules:** `S3Client` with `endpoint` and `forcePathStyle: true`, so AWS S3 later is only env changes. Sign content type and length into the upload URL. Keys look like `<kind>/<ownerId>/<uuid>`, never user input; a request that attaches a key must own it. Allowed types: `image/jpeg`, `image/png`, `audio/webm`, `audio/mp4`. `S3_PUBLIC_ENDPOINT` is the address used in signed URLs, because a phone cannot reach `localhost`. The bucket needs a CORS rule for `APP_ORIGIN` so the browser can upload. CI gets a MinIO service.

- [ ] Tests against MinIO: upload via the signed URL then download returns the same bytes; an unsigned GET returns 403; an upload with a different content type is refused. Implement, commit `feat: add private file storage`.

### Task 3: Task types

**Files:** `web/prisma/schema.prisma`, `web/src/server/tasks/types.service.ts`, `api/v1/task-types/{route,[id]/route}.ts`, `shared/src/tasks.ts`, `web/tests/task-types.test.ts`
**Produces:**
- `ProofKind = "CHECK" | "PHOTO" | "LOCATION" | "QR" | "NUMBER" | "OTP"`
- `Step = { name: string; proofs: ProofKind[] }`
- Model `TaskType { name unique, steps Json, trackLocation Boolean, active }`
- `createTaskType(actor, input)`, `updateTaskType(actor, id, input)`, `listTaskTypes(actor)`

**Rules:** Admin writes; managers read. 1–10 steps, each 1–6 distinct proofs. Editing a type does not change existing runs (they copy `steps`). Seed: Open shop, Cleaning, Print labels.

- [ ] Tests: admin creates "Unload truck" with two steps and reads it back; empty steps → `VALIDATION`; manager create → `FORBIDDEN`. Implement, commit `feat: add task types`.

### Task 4: Tasks, runs and submitting

**Files:** schema, `web/src/server/tasks/{repo,tasks.service,runs.service}.ts`, `api/v1/tasks/*`, `api/v1/runs/{route,[id]/{claim,submit,fail}/route}.ts`, `web/tests/runs.test.ts`
**Produces:**
- Model `Task { taskTypeId, title, details, siteId, assigneeId?, createdById, deadlineTime "HH:mm", repeat ONCE|DAILY, startDate, referencePhotoKey?, voiceNoteKey?, targetLat?, targetLng?, active }`
- Model `TaskRun { taskId, date, siteId, assigneeId?, steps Json, dueAt, status, submittedAt?, reviewedById?, reviewedAt?, reason?, escalatedAt?; @@unique([taskId, date]) }`
- `RunStatus = PENDING | IN_PROGRESS | SUBMITTED | APPROVED | FAILED | OVERDUE | EXCUSED` (a rejection returns the run to `PENDING` with `reason` set)
- `createTask(actor, input, now)`, `materializeRuns(date: string): Promise<number>`, `claimRun(actor, runId)`, `submitRun(actor, runId, now)`, `failRun(actor, runId, reason)`, `myRuns(actor, date)`, `boardRuns(actor, date)`

**Also:** `api/v1/runs/[id]/files/route.ts` returns signed URLs for the reference photo and voice note.
**Rules:**
- `startDate` is tomorrow, or today with `startToday`. `dueAt = istDateTime(date, deadlineTime)`.
- `materializeRuns(date)`: every active `DAILY` task with `startDate <= date`, plus every `ONCE` task with `startDate <= date` that has no run yet (so a missed scheduler day loses nothing).
- A deactivated or moved assignee → the run is created unassigned and the manager notified.
- Files of a run are visible to its assignee, that site's manager and admins only.
- A `siteId` in the input must match the assignee's site.
- Admin assigns anyone; manager only `STAFF` in own site; others `NOT_FOUND`. No assignee = open to the whole site; `claimRun` is a compare-and-swap (`updateMany where assigneeId = null`), loser gets `CONFLICT`. Only the assignee submits. Submitting an `OVERDUE` run is allowed. A run with a non-`CHECK` proof → `VALIDATION` "needs Phase 3" until then. `startToday` also materializes today's run immediately; a past `deadlineTime` with `startToday` → `VALIDATION`.

- [ ] Write failing tests:

```ts
it("appears tomorrow, not today", async () => {
  await createTask(manager, input, ist("2026-01-01", "10:00"));
  await materializeRuns("2026-01-01");
  expect(await myRuns(staff, "2026-01-01")).toHaveLength(0);
  await materializeRuns("2026-01-02");
  expect(await myRuns(staff, "2026-01-02")).toHaveLength(1);
});
it("materializing twice makes one run", async () => {
  await materializeRuns("2026-01-02"); await materializeRuns("2026-01-02");
  expect(await db.taskRun.count()).toBe(1);
});
it("only one person wins an open task", async () => {
  const r = await Promise.allSettled([claimRun(staffA1, run.id), claimRun(staffA2, run.id)]);
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
});
it("a one-off task is still created if the scheduler missed its day", async () => {
  await createTask(manager, { ...input, repeat: "ONCE" }, ist("2026-01-01", "10:00"));
  await materializeRuns("2026-01-03");
  expect(await db.taskRun.count()).toBe(1);
});
it("manager cannot assign to another site", async () => {
  await expect(createTask(managerA, { ...input, assigneeId: staffB.id }, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
});
it("only the assignee can submit", async () => {
  await expect(submitRun(otherStaff, run.id, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
});
```

- [ ] Run (FAIL), implement, run (PASS), commit `feat: add tasks and daily runs`.

### Task 5: Scheduler and in-app notifications

**Files:** `web/src/server/jobs/{tick,daily-runs}.ts`, `web/src/server/notify/service.ts`, `api/internal/tick/route.ts`, `web/scripts/tick.ts`, `api/v1/notifications/route.ts`, `web/tests/tick.test.ts`
**Produces:**
- `interface Job { name: string; run(now: Date): Promise<void> }`, `tick(now: Date, jobs?: Job[]): Promise<{ failed: string[] }>`
- Model `Notification { userId, kind, title, body, runId?, dedupeKey unique, createdAt, sentAt?, readAt? }`
- `notify(userId: string, n: { kind: string; title: string; body: string; runId?: string; dedupeKey: string }): Promise<void>` (a repeated key does nothing)

**Rules:** Route needs `Authorization: Bearer $CRON_SECRET`. `npm run tick` calls the same function. What triggers it every minute is a deployment setting (Phase 4). One job failing does not stop the others.

**Env:** `CRON_SECRET` (min 32 chars).

- [ ] Tests: wrong secret → 401; two ticks → one run, one notification; a throwing job is listed in `failed` and later jobs still run. Implement, commit `feat: add scheduler and notifications`.

### Task 6: Audit, bulk approve and escalation

**Files:** `web/src/server/tasks/review.service.ts`, `jobs/escalate-review.ts`, `api/v1/runs/{approve/route,[id]/reject/route}.ts`, `web/tests/review.test.ts`
**Produces:** `approveRuns(actor, runIds: string[], now): Promise<{ approved: string[]; skipped: { id: string; reason: string }[] }>`, `rejectRun(actor, runId, reason: string, now)`, `excuseRun(actor, runId, reason, now)`.

**Rules:** Admin: any run. Manager: runs of `STAFF` in own site. Never own run. Only `SUBMITTED` can be approved or rejected. Rejection needs a reason, sets `PENDING`, notifies the assignee. Escalation notifies admins once when `submittedAt` is over 24 hours old. All audited.

- [ ] Tests: manager approving own run → `FORBIDDEN`; other site → `NOT_FOUND`; bulk of 3 with 1 already approved → 2 approved, 1 skipped; reject → status `PENDING`, reason stored; at 25 h one escalation notification, at 26 h still one. Implement, commit `feat: add task audit`.

### Task 7: Leave

**Files:** schema, `web/src/server/leave/service.ts`, `api/v1/leave/{route,[id]/route}.ts`, `api/v1/runs/[id]/reassign/route.ts`, `web/tests/leave.test.ts`
**Produces:** Model `Leave { userId, fromDate, toDate, status PENDING|APPROVED|REJECTED, approvedById? }`, `requestLeave(actor, from, to)`, `decideLeave(actor, id, approve)`, `isOnLeave(userId: string, date: string): Promise<boolean>`, `reassignRun(actor, runId, userId)`.

**Rules:** Manager decides for own site staff; admin for managers. On approval, open runs in the range become unassigned and the manager is notified. `materializeRuns` creates runs for people on leave with no assignee and notifies the manager.

- [ ] Tests: approve → existing run unassigned; next materialize creates an unassigned run; own leave approval → `FORBIDDEN`; `toDate < fromDate` → `VALIDATION`. Implement, commit `feat: add leave`.

### Task 8: Task CSV import

**Files:** modify `web/src/server/import/service.ts`, `api/v1/import/tasks/route.ts`
**Produces:** `importTasks(actor, csv, now): Promise<{ created: number }>`; columns `title,details,taskType,site,assigneePhone,deadline,repeat`.
- [ ] Same all-or-nothing rules and tests as Phase 1 users import (bad row lists every error, nothing written). Commit `feat: import tasks from csv`.

### Task 9: Web screens

**Files:** `web/src/app/(portal)/{task-types,tasks,board,review,leave}/page.tsx`
Task type builder (add steps, tick proofs). New task form with reference photo and a browser voice recording (`MediaRecorder`, 2-minute stop). Board: runs by person with status and a `tel:` Call link. Review: grid with multi-select Approve, Reject with reason.
- [ ] Verify: `npm run build -w web`; in the browser, create a new task type, assign it with a voice note, approve a submission. Commit `feat: add task screens`.

### Task 10: Mobile screens

**Files:** `mobile/app/{tasks,task/[id],leave,new-task,review}.tsx`
Today's tasks, task detail (reference photo, play voice note, Submit, "Can't do this" with reason, Claim for open tasks), leave request. Managers: new task with voice recording (`expo-audio` `useAudioRecorder`), review list.
- [ ] Verify on a phone: manager records a voice task with "start today", staff plays it and submits, manager approves. Commit `feat: add mobile task screens`.

---

**Done when:** an admin creates a new task type without code, and a task made today appears tomorrow.

KISS: one scheduler function and one notification table serve every later phase.
