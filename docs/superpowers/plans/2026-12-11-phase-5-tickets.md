# Phase 5: Tickets — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Before executing, check consumed names against `main`; earlier phases may have changed them.
> **Read `conventions.md` first** — it lists the names that exist in the code.

**Goal:** Anyone can raise a ticket; it reaches the right person and escalates if ignored.

**Architecture:** A `tickets` module using the same storage, notifications and scheduler.

**Spec:** §7, §10 (report a problem), §11 (damage report)

## Global Constraints

- All earlier constraints apply.
- Categories: `EQUIPMENT`, `IT_BILLING`, `STOCK`, `HR`, `CUSTOMER_COMPLAINT`, `TASK_DISPUTE`.
- Response deadlines: `HIGH` 2 h, `MEDIUM` 8 h, `LOW` 24 h (my choice; settings).
- Until routes are configured, every ticket goes to an admin.
- Visible to: raiser, assignee, that site's manager, admins. `HR` tickets: raiser, assignee and admins only.

**Consumes:** Phase 2 `notify`, `storage`, `Job`, `failRun`, `excuseRun`, `reassignRun`. Phase 3 `endDay`, `openRuns`.

## Review Focus

1. A staff member opens another person's ticket by ID → `NOT_FOUND`. *Task 2.*
2. A complaint about a manager filed as `HR` is not visible to that manager. *Task 2.*
3. The routed person has been deactivated → goes to an admin. *Task 1.*
4. Escalation job runs twice → escalates one level once. *Task 3.*
5. A reported problem unblocks "End my day". *Task 4.*

## Refinements

These are requirements of the tasks they name.

- **Task 1:** a ticket is never routed to the person who raised it; use the next fallback.
- **Task 1:** the routed person may be staff on another site; being the assignee gives access to that ticket only.
- **Task 2:** add file kind `ticket` to `upload-url`, allowed to every role.
- **Task 2:** a `RESOLVED` ticket closes itself after 7 days (scheduler job).
- **Task 3:** reopening sets a new `dueAt`, so it can escalate again.
- **Task 4:** report a problem only on your own run while it is `PENDING`, `IN_PROGRESS` or `OVERDUE`; otherwise `CONFLICT`.

---

### Task 1: Routing

**Files:** schema, `web/src/server/tickets/routing.ts`, `api/v1/ticket-routes/route.ts`, `web/tests/routing.test.ts`
**Produces:** Model `TicketRoute { category, siteId?, assigneeId; @@unique([category, siteId]) }`, `routeTicket(category, siteId: string): Promise<string>`.
**Rules:** Site route, else all-sites route, else the oldest active admin. Skip inactive assignees. Admin edits routes.
- [ ] Tests for each fallback. Implement, commit `feat: add ticket routing`.

### Task 2: Ticket life cycle

**Files:** schema, `web/src/server/tickets/service.ts`, `api/v1/tickets/{route,[id]/{route,comments/route,status/route}}.ts`, `web/tests/tickets.test.ts`
**Produces:** Models `Ticket { raisedById, siteId, category, priority, status, assigneeId, description, photoKey?, runId?, item?, quantity?, level Int, dueAt, createdAt }`, `TicketComment { ticketId, authorId, body, photoKey?, at }`; `raiseTicket(actor, input, now)`, `setStatus(actor, id, status)`, `comment(actor, id, input)`, `listTickets(actor)`.
**Rules:** `OPEN → ASSIGNED → IN_PROGRESS → RESOLVED → CLOSED`, or `RESOLVED → REOPENED → IN_PROGRESS`. Only the assignee or admin progresses it; only the raiser or admin closes or reopens. Assignee and raiser are notified of changes. History is audited.
- [ ] Tests: every allowed transition, one disallowed (`OPEN → CLOSED` → `CONFLICT`), the visibility rules. Implement, commit `feat: add tickets`.

### Task 3: Escalation

**Files:** `web/src/server/jobs/ticket-escalation.ts` + test
**Rules:** Past `dueAt` and not yet `IN_PROGRESS` or later → level 1: site manager; level 2: admin. New `dueAt` from the same priority. Skip a level whose person is already the assignee.
- [ ] Tests: HIGH ticket at +1 h unchanged, +2 h to manager, +4 h to admin, repeat tick no change. Implement, commit `feat: escalate ignored tickets`.

### Task 4: Report a problem, disputes, damage

**Files:** `web/src/server/tickets/from-task.ts`, `api/v1/runs/[id]/{problem,dispute}/route.ts`, `web/tests/from-task.test.ts`
**Produces:** `reportProblem(actor, runId, input, now)`, `disputeRejection(actor, runId, text, now)`.
**Rules:** Report problem: marks the run `FAILED` and creates a ticket linked by `runId`, in one transaction; the manager can then excuse, reassign or move it. Dispute: only the assignee of a run that was rejected; one open dispute per run; assigned to someone other than the rejecter (an admin). Damage report: a `STOCK` ticket requiring photo, item and quantity > 0.
- [ ] Tests: problem → `endDay` succeeds; dispute on a never-rejected run → `CONFLICT`; second dispute → `CONFLICT`; damage without photo → `VALIDATION`. Implement, commit `feat: raise tickets from tasks`.

### Task 5: Screens

**Files:** `web/src/app/(portal)/tickets/*`, `mobile/app/tickets/*`, buttons on the mobile task screen
List with filters, new ticket with camera, thread, status buttons, route settings (admin web).
- [ ] Verify: raise from a phone, resolve on web, close on phone. Commit `feat: add ticket screens`.

---

**Done when:** a ticket reaches the right person, escalates when ignored, and a reported problem unblocks check-out.

KISS: disputes, damage reports and blocked tasks are all just tickets.
