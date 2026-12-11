# Phase 4: Reminders, Daily Summary and Pilot — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Before executing, check consumed names against `main`; earlier phases may have changed them.
> **Read `conventions.md` first** — it lists the names that exist in the code.

**Goal:** Staff are reminded before deadlines, managers can chase them, and the app is ready for a pilot.

**Architecture:** New jobs on the Phase 2 scheduler write notifications; one job delivers them as push. The phone also schedules local copies.

**Tech Stack:** `expo-server-sdk`, `expo-notifications`, `expo-local-authentication`, Docker.

**Spec:** §4 Reminders, §10, §16

**Precondition (user):** an Expo account and Android push (FCM) credentials; push does not work in Expo Go on Android.

## Global Constraints

- All earlier constraints apply.
- First reminder 120 minutes before the deadline, then urgent every 15 minutes until submitted. Both are settings.
- At the deadline: `OVERDUE`; notify the site manager, or admins for a manager's task.
- No reminders for people on leave. Reminders go to checked-in people; if the assignee is not checked in, tell the manager once instead.
- Nudge: at most one per run every 5 minutes.

**Consumes:** Phase 2 `notify`, `Notification`, `Job`, `tick`, `TaskRun`, `isOnLeave`. Phase 3 `isCheckedIn`, `Shift`. Phase 1 `Device.pushToken`, `audit`.

## Review Focus

1. Task submitted between reminder creation and sending → nothing is sent. *Task 3.*
2. Scheduler was down for an hour → one reminder on recovery, not four. *Task 1.*
3. Phone app deleted (dead push token) → token cleared, other sends unaffected. *Task 3.*
4. Deadline at 00:30 → reminder starts at 22:30 the previous day. *Task 1.*
5. Scheduler runs twice → one push. *Task 2.*

## Refinements

These are requirements of the tasks they name.

- **Task 3:** logging out, deactivation and password reset clear `Device.pushToken`. Otherwise a shared phone keeps receiving the previous person's reminders. Test each.
- **Task 3:** never push to an inactive user.
- **Task 2:** an unclaimed open task has nobody to remind: notify the site manager once, at the first reminder slot.
- **Task 6:** ask for notification permission after login and create the Android "urgent" channel before scheduling. If permission is refused, show a banner and tell the manager once.
- **Task 6:** logout cancels all local notifications.
- **Task 7:** production needs HTTPS `APP_ORIGIN`, a proxy that appends `x-forwarded-for` (login rate limiting depends on it), real S3 settings, and fresh secrets. `docs/deploy.md` lists every env var, and sets a request timeout of at least 2 minutes: a 500-person import hashes passwords one by one.
- **Task 7:** build the installable Android app (`eas build` or a local release build) pointing at the production address; a pilot cannot use Expo Go.

---

### Task 1: Reminder timing

**Files:** `web/src/server/jobs/reminder-slot.ts` + test
**Produces:** `reminderSlot(dueAt: Date, now: Date, leadMin?: number, repeatMin?: number): number | null` — `0` normal, `1+` urgent, `null` outside the window.

- [ ] Write failing test, implement, commit `feat: add reminder timing`.

```ts
const due = new Date("2026-01-01T17:30:00Z"); // 11 PM IST
const before = (min: number) => new Date(due.getTime() - min * 60_000);
expect(reminderSlot(due, before(121))).toBeNull();
expect(reminderSlot(due, before(120))).toBe(0);
expect(reminderSlot(due, before(106))).toBe(0);
expect(reminderSlot(due, before(105))).toBe(1);
expect(reminderSlot(due, before(1))).toBe(7);
expect(reminderSlot(due, due)).toBeNull();
```

### Task 2: Reminder and overdue jobs

**Files:** `web/src/server/jobs/{reminders,overdue}.ts`, `web/tests/reminder-jobs.test.ts`
**Rules:** Notification `dedupeKey` = `reminder:<runId>:<slot>`, so only the current slot is ever sent. Open = `PENDING` or `IN_PROGRESS`. Overdue job moves open runs past `dueAt` to `OVERDUE` and notifies once.

- [ ] Tests: 9 PM tick → one normal; two ticks → still one; 9:15 → urgent; submitted → none; on leave → none; not checked in → manager notified once; 11 PM → `OVERDUE`, manager notified; manager's task → admin notified. Implement, commit `feat: send task reminders`.

### Task 3: Push delivery

**Files:** `web/src/server/notify/{push,expo-push,deliver}.ts`, `api/v1/me/push-token/route.ts`, `web/tests/push.test.ts`
**Produces:** `interface PushSender { send(m: { to: string; title: string; body: string; urgent: boolean; data?: Record<string, string> }[]): Promise<{ to: string; ok: boolean; error?: string; ticketId?: string }[]> }`, Job `deliver-notifications`, Job `push-receipts`.
**Rules:** Claim rows (set `sentAt`) before sending so two ticks cannot double send; on a network failure clear `sentAt` to retry. Before sending a reminder, re-read the run and drop it if no longer open. Check receipts after 15 minutes; `DeviceNotRegistered` clears the token. Urgent uses a high-priority channel with sound.

- [ ] Tests with a fake sender covering each rule. Implement with `expo-server-sdk`, commit `feat: deliver push notifications`.

### Task 4: Nudge, call and phone-change alert

**Files:** `api/v1/runs/[id]/nudge/route.ts`, `web/src/server/tasks/nudge.ts`, board pages (web and mobile), modify `auth/sessions.ts`
**Produces:** `nudge(actor, runId, now)`.
- [ ] Tests: other site → `NOT_FOUND`; second nudge within 5 minutes → `RATE_LIMITED`; submitted run → `CONFLICT`; a new-phone login notifies the site manager. Add Nudge and Call (`tel:`) buttons to every unfinished run. Commit `feat: add nudge and call`.

### Task 5: Daily summary

**Files:** `web/src/server/jobs/daily-summary.ts` + test; env `DAILY_SUMMARY_AT` (default `23:30` IST)
**Rules:** Per site to its managers, and one all-sites summary to admins: done, late, missed, waiting for review, names not checked out. Once per site per day.
- [ ] Tests: counts match a seeded day; second tick sends nothing; before the set time sends nothing. Commit `feat: send daily summary`.

### Task 6: Phone reminders and fingerprint unlock

**Files:** `mobile/lib/{reminders,lock}.ts` + tests
**Rules:** After each task sync, cancel all local notifications and schedule one per slot for open runs (`SchedulableTriggerInputTypes.DATE`), keeping the nearest 60 (iOS limits pending ones). Cancel on submit. Show a push and its local twin only once (same identifier). Fingerprint unlock is an optional setting using `expo-local-authentication`.
- [ ] Tests for the schedule list: 8 slots for a task 3 hours away; none after submit. Verify on a phone in airplane mode. Commit `feat: add on-device reminders`.

### Task 7: Pilot readiness

**Files:** `Dockerfile`, `docker-compose.prod.yml`, `docs/deploy.md`, `api/health/route.ts`, `web/scripts/{backup,restore}.sh`
**Rules:** One image. Scheduler is a small compose service that calls `/api/internal/tick` every minute; on AWS it becomes an EventBridge schedule. HTTPS at the proxy. Daily `pg_dump`. Errors logged as JSON, with an alert hook.
- [ ] Verify: `docker compose -f docker-compose.prod.yml up` serves `/api/health` 200; take a backup and restore it into an empty database; the scheduler log shows a tick each minute. Commit `chore: add deployment and backups`.
- [ ] **Ask the user where to host before deploying anything.**

---

**Done when:** an 11 PM task reminds at 9 PM, and the app runs in one shop and one godown.

KISS: reminders are just another job writing to the same notification table.
