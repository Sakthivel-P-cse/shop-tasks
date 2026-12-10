# Phase 8: Automation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Before executing, check consumed names against `main`; earlier phases may have changed them.
> **Read `conventions.md` first** — it lists the names that exist in the code.

**Goal:** Tasks assign and reassign themselves, get created by events, and spot checks happen.

**Architecture:** An `automation` module of jobs and event handlers on the existing scheduler.

**Spec:** §12

## Global Constraints

- All earlier constraints apply.
- Auto-assign: active, checked in, not on leave, same site, fewest open runs.
- Not accepted in 15 minutes → next person; after 2 tries → manager. Settings.
- Spot check: at most 2 per person per week, 15-minute deadline, only to checked-in staff. Settings, off by default per site.

**Consumes:** Phase 3 `isCheckedIn`, `Shift`. Phase 2 `createTask`, `TaskRun`, `reassignRun`, `notify`, `Job`. Phase 7 `Transfer`.

## Review Focus

1. Nobody is checked in → task waits, manager told once; it is assigned when someone arrives. *Task 1.*
2. Person accepts at the same moment the timeout fires → they keep it. *Task 2.*
3. The same event delivered twice → one task. *Task 3.*
4. A person does not get a spot check when about to leave or already given 2 this week. *Task 4.*

## Refinements

These are requirements of the tasks they name.

- **Task 1:** only `STAFF` are auto-assigned.
- **Task 2:** submitting a step counts as accepting.
- **Task 3:** tasks created by the system have no creator: make `Task.createdById` optional, and show "Automatic" on screen.
- **Task 3:** an event task's `dueAt` is `now + dueInMinutes`, even past midnight; create the run directly rather than from `deadlineTime`.
- **Task 4:** at most one spot check per person per day, never on leave. Photos from spot checks follow the same 90-day deletion.

---

### Task 1: Auto-assign

**Files:** schema (`Task.assignMode PERSON|SITE_OPEN|AUTO`, `TaskRun.assignedAt?, acceptedAt?, tries Int`), `web/src/server/automation/assign.ts`, `jobs/assign.ts`, test
**Produces:** `pickAssignee(siteId: string, now: Date, exclude?: string[]): Promise<string | null>`.
**Rules:** Tie → longest since last assignment.
- [ ] Tests: fewest open wins; on leave, not checked in and excluded people are skipped; nobody → `null` and one manager notification. Implement, commit `feat: auto-assign tasks`.

### Task 2: Accept and reassign

**Files:** `api/v1/runs/[id]/accept/route.ts`, `jobs/reassign.ts`, mobile Accept button, test
**Produces:** `acceptRun(actor, runId, now)`.
**Rules:** Only auto-assigned runs need accepting. Reassign with a compare-and-swap on `acceptedAt = null`. After 2 tries unassign and notify the manager.
- [ ] Tests: 14 min unchanged; 15 min moves to someone else; accepted never moves; third time goes to manager. Implement, commit `feat: reassign ignored tasks`.

### Task 3: Triggered tasks

**Files:** schema `TriggerRule { event, siteId, taskTypeId, title, dueInMinutes, active }`, `TriggeredEvent { key unique }`, `web/src/server/automation/triggers.ts`, admin page, test
**Produces:** `emit(event: "TRANSFER_DISPATCHED" | "BILL_CREATED", payload: { key: string; siteId: string; details: string }, now): Promise<void>`.
**Rules:** One task per event key per rule, assigned with `AUTO`. Replace Phase 7's built-in receive-run creation with `TRANSFER_DISPATCHED`. Phase 9 emits `BILL_CREATED` (bill → delivery).
- [ ] Tests: emit twice → one task; inactive rule → none. Implement, commit `feat: create tasks from events`.

### Task 4: Spot checks

**Files:** schema `SpotCheckSetting { siteId unique, enabled, perWeek, minutes }`, `jobs/spot-check.ts`, settings page, test
**Produces:** Job `spot-check(random: () => number)`.
**Rules:** Photo + location task, random times 10:00–18:00 IST; never within an hour of check-in. Counts toward score like any task.
- [ ] Tests with a fixed random: respects weekly limit, checked-in only, disabled site gets none. Implement, commit `feat: add spot checks`.

---

**Done when:** an ignored task moves to the next person, and a dispatch creates a receive task by itself.

KISS: automation only creates and moves ordinary tasks.
