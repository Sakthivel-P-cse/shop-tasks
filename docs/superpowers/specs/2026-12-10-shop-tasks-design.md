# Shop Tasks: Plan and System Design (v6)

Status: approved. Build plans for all nine phases are in `../plans/`.

## 1. What it does

A task app for any workplace: shops, godowns, delivery. People get tasks, complete them with proof before a deadline, and are audited and ranked. Anyone can raise tickets. Billing activity from the existing system is brought in for audit.

**Core idea:** the system knows about tasks, not job titles. What a shop employee, godown worker or delivery agent does differently is only which task types they are given. New kinds of work are set up by an admin, with no code change.

**Success:** managers see at a glance what is not done and chase it; proof of presence is hard to fake; one site's people cannot touch another site's data.

**Priorities:** geofencing integrity, security, robustness.

**Not in scope:** payroll, full inventory management (only transfers and damage reports), replacing the billing system.

## 2. Clients

| Who | Mobile app | Web portal |
|---|---|---|
| Staff | yes | no |
| Manager, Admin | yes | yes |

- **Mobile:** one React Native (Expo) app; screens depend on role.
- **Web:** Next.js portal. Alternative is Expo's web build (one UI codebase, but weaker for tables, dashboards and reports). Pick: Next.js.

## 3. Roles and sites

Three roles. A job title (cashier, loader, driver) is just a label on the user.

A **site** is any place work happens: shop or godown. Each has its own location and radius.

| Action | Admin | Manager | Staff |
|---|---|---|---|
| Create users (incl. admins), sites, task types | yes | no | no |
| Assign tasks | anyone | own site | no |
| Complete own tasks | - | yes | yes |
| Audit proof | all | own site | no |
| Raise tickets | yes | yes | yes |
| Resolve tickets | any | routed to them | routed to them |
| See rankings across all sites | yes | yes | yes |

Rankings expose only name, site, rank and score.

## 4. Tasks

### Task types

A task type is a reusable recipe: a name and one or more **steps**, each asking for any of these proofs:

| Proof | Staff does |
|---|---|
| Check | Taps done |
| Photo | Takes a picture |
| Location | Is at the required place |
| QR scan | Scans a code at the site, on a rack or on a package |
| Number | Enters a count, weight or cash amount |
| OTP | Enters a code from the customer |

| Example task type | Steps |
|---|---|
| Open shop | Location + QR |
| Cleaning | Photo |
| Print labels | Check |
| Godown stock count | QR (rack) + Number |
| Unload truck | Photo, then Number (boxes received) |
| Delivery | Pick up: Location, Number (packages). Drop: Location + OTP |

### Voice notes

Admin or manager can record a voice note (up to 2 minutes) when assigning a task, instead of or with typed details. Staff play it on the task screen. Stored privately, like photos.

### Life cycle (same for every task)

```
Created (one-off or daily) -> PENDING on its day -> IN PROGRESS (multi-step)
  -> SUBMITTED -> APPROVED
               -> REJECTED with reason -> PENDING again
  -> cannot be done -> FAILED with reason
  -> deadline passed -> OVERDUE (can still submit, marked late)
```

- Assign to one person, or to a whole site where the first to accept takes it (e.g. a truck arrives at the godown).
- New tasks appear the next day; "start today" for urgent ones. Day boundary is midnight IST.
- Nobody audits their own task.

### Reminders (11 PM deadline)

| Time | Action |
|---|---|
| 9 PM | One normal reminder |
| Every 15 min after | Urgent reminder with sound and vibration, until submitted |
| 11 PM | OVERDUE; manager notified (admin for a manager's task) |

Sent by server push, and also scheduled on the phone when tasks sync, so they fire without network. Manager board has **Nudge** and **Call** on every unfinished task.

## 5. Geofencing

No single check stops faking, so each location submission passes several, all judged on the server.

| Layer | Stops |
|---|---|
| Distance from target within radius (per site, default 100 m) | Submitting from home |
| GPS accuracy must be good enough, else "retry near a window" | Vague readings |
| Mock-location flag from the phone must be false | Fake GPS apps |
| App and device integrity check (Play Integrity / Apple App Attest) | Modified app, scripts, emulators |
| One-time code from server, expires in 2 minutes | Replaying an old submission |
| One active phone per user; logging in on a new one logs out the old and tells the manager | Friend submitting for you |
| Server time only | Changing the phone clock |
| Optional rotating QR on a shop device, for critical tasks (open/close shop) | Anything that only fakes GPS |

- The target defaults to the site; a task can set its own point (delivery drop).
- Location proof needs network.
- Position, accuracy and every check result are stored for audit. Failed attempts are logged and shown to the manager.
- A rooted phone and a determined cheat can still beat GPS checks. The shop QR is the answer where it matters.
- Staff are not tracked, except during a task type with tracking switched on (section 6).

## 6. Delivery

Delivery is a task type, not a separate system. It uses the same assignment, proof, reminders, audit and ranking.

It needs only two extra settings, available to any task type:
- **Its own target location** (the customer's address) for the drop step.
- **Track while in progress:** the manager sees live position from first step to last, with a visible indicator and the person's consent.

## 7. Tickets

```
OPEN -> ASSIGNED -> IN PROGRESS -> RESOLVED -> CLOSED (by raiser)
                                           -> REOPENED
```

- Raise with category, priority, description, photo.
- A routing table maps **category + site -> official**; unmatched goes to an admin. Admins edit the table.
- Starting categories: Equipment, IT/Billing, Stock, HR, Customer complaint, Task dispute.
- Each priority has a response deadline; missing it escalates to the next level, using the same scheduler as task reminders.
- Comment thread and full history.

## 8. Billing integration

The existing billing system stays the source of truth. A connector copies bills in; it never writes back.

```
Billing system --(webhook | API pull | CSV upload)--> Connector -> BillRecord -> Audit screen
```

- Admin maps billing user IDs to app users.
- Auto-flagged for review: cancelled bills, refunds, discounts above a limit, bills outside shop hours, cash mismatch on delivery.
- Re-importing the same bill does nothing (unique on external bill ID).
- **Blocked until we know which billing system it is.** Only the connector changes per system.

## 9. Gamification

- Approved on time 10, approved late 5, missed 0.
- Ranked by percentage of available points, weekly and monthly. Minimum 10 tasks to be ranked.
- Site score is the average of its staff.
- Top performers across all sites, top sites, streaks. Filter by task type to compare like with like.

- **Badges:** earned automatically (e.g. 7-day streak, 100 tasks on time).
- **Weekly site challenge:** admin sets a goal; sites compete on it.
- **Employee of the week:** the top scorer, announced to everyone every Monday.

## 10. Daily flow

```
Check in at site (geofenced) -> do tasks -> End my day -> Check out
```

- Tasks, alarms and auto-assignment go only to people who are checked in. This also records attendance.
- **No ending the day with open tasks.** "End my day" works only when every task due today is submitted or failed with a reason.
- A task that truly cannot be done: **Report a problem** on the task raises a ticket; the manager then reassigns, moves or excuses it. This unblocks check-out.
- A manager can force check-out (emergency), with a reason, logged.
- The app cannot stop someone physically leaving; it records an incomplete day and tells the manager.

**Helpers**
- **Reference photo:** a task shows what "done" looks like.
- **Bulk approve:** manager swipes through proofs and approves many at once.
- **Daily summary:** end-of-day message to managers and admins: done, late, missed, who did not check out.

## 11. Godown

All built on task types, so little new code.

- **Barcode scanning:** the QR proof also reads product barcodes.
- **Stock transfer:** godown submits a dispatch task (items, quantities) -> a receive task is created at the destination -> counts that do not match are flagged.
- **Damage report:** a ticket with photo, item and quantity.
- **Equipment checks:** recurring tasks for fire extinguishers, freezers, vehicles.

## 12. Automation

| Rule | Behaviour |
|---|---|
| Triggered tasks | An event creates a task: new bill -> delivery, dispatch -> receive |
| Auto-assign | Goes to the checked-in person at the site with the fewest open tasks |
| Auto-reassign | Not accepted within 15 min -> next person; after 2 tries -> manager |
| Spot check | Random surprise photo task with a short deadline, only to checked-in staff, limited per week |

All run on the same scheduler. Limits are settings.

## 13. Motivation

- **Rewards:** admin lists rewards (bonus, day off) with a point price; staff request, admin approves.
- **Kudos:** manager sends a thank-you with a few bonus points, capped per week. Bonus points count toward rewards, not ranking.
- **My progress:** each person's own weekly trend.

## 14. Connecting and moving data

- **API:** documented REST API; other systems connect with an API key limited to what they need.
- **Webhooks:** the app notifies other systems when a task, delivery or ticket changes.
- **Import:** users, sites and tasks from CSV/Excel.
- **Export:** any list or report to CSV/Excel.
- Billing (section 8) uses these same doors.

## 15. Architecture

```
Expo app            Web portal (browser)
      \                 /
       HTTPS, REST
                |
   Next.js server (one deployable: API + web portal)
   modules: auth | org | tasks | proof
            tickets | billing | ranking | notify
                |
   Postgres   File storage   Job scheduler   Push
```

- **Hosting is decided later.** Postgres + Prisma, S3-style storage and a Docker container run on AWS (RDS, S3, ECS) or elsewhere.
- One server, not microservices. Modules talk through their service interfaces so one can be split out later if needed.
- Scheduler runs every minute: create daily tasks, send reminders, mark overdue, escalate tickets. All jobs are safe to run twice.

### Code standards

- Layers: route (input validation) -> service (business rules) -> repository (database).
- SOLID where it pays: interfaces only at the external edges (database, storage, push, billing connector, SMS), so each can be swapped or faked in tests. A new proof type or billing system is a new class; a new task type is only data, not edits across the code.
- TypeScript strict, no `any`. Shared types between app, web and server (one repo).
- Tests for permissions, geofence rules, state changes and scoring. CI runs them before merge.
- Robustness: database transactions for state changes, retries for push and billing import, structured logs, error alerts, daily backups with a tested restore.

## 16. Security

**Login**
- Phone number + password; accounts created by an admin; first login forces a password change.
- Passwords hashed with argon2id. Rate limit and temporary lockout after failed tries. Two-step code for admins.

**Sessions (JWT)**
- Access token: 15 minutes.
- Refresh token: 30 days of inactivity, replaced on every use, stored hashed on the server. Reusing an old one logs out that user.
- Stored in the phone's secure storage; in an httpOnly secure cookie on web.
- Deactivating a user, changing a password or changing phone ends all sessions.
- Optional fingerprint unlock on the app.

**Everything else**
- Role and site checked on the server for every request.
- All input validated. HTTPS only. Secrets in a secrets manager.
- Photos are private, shown through short-lived links, deleted after 90 days.
- Append-only audit log: who did what, when, from which device.
- Verified against OWASP ASVS (server) and MASVS (mobile).

| Threat | Defence |
|---|---|
| Fake GPS | Section 5 |
| Same photo reused | Camera only in app; duplicate image detection |
| Stolen token | Short life, rotation, device binding |
| Manager reads another site | Server-side site scoping, tested |
| Password guessing | Rate limit, lockout |
| Insider edits history | Append-only audit log |

## 17. Data model

| Table | Key fields |
|---|---|
| Site | name, kind (SHOP/GODOWN), lat, lng, radiusM |
| User | name, phone, passwordHash, role, jobTitle, siteId, billingUserId, active |
| Device | userId, deviceId, pushToken |
| Session | userId, deviceId, refreshHash, expiresAt, revokedAt |
| TaskType | name, steps (list of required proofs), trackLocation |
| Task | taskTypeId, title, details, referencePhotoKey, voiceNoteKey, siteId, assigneeId, createdById, billRecordId, deadlineTime, repeat, targetLat, targetLng |
| TaskRun | taskId, date (unique together), assigneeId, dueAt, status, reviewedById, reason |
| Proof | taskRunId, step, photoKey, photoHash, lat, lng, accuracyM, number, checkResults |
| Leave | userId, fromDate, toDate, status, approvedById |
| Shift | userId, siteId, checkInAt, checkOutAt, forcedById, reason |
| PointEntry | userId, points, source (KUDOS/REDEEM), byId, at |
| Reward | name, cost, active |
| Badge | userId, kind, earnedAt |
| Challenge | goal, startDate, endDate |
| ApiKey / Webhook | name, hashed key or URL, scopes |
| Ticket | raisedById, category, priority, status, assigneeId, siteId, dueAt |
| TicketComment | ticketId, authorId, body, photoKey |
| TicketRoute | category, siteId, assigneeId |
| BillRecord | externalId (unique), siteId, userId, amount, type, billedAt, flag |
| AuditLog | actorId, action, target, at |

## 18. Phases

| # | Delivers | Done when |
|---|---|---|
| 1 | Login, sessions, roles, sites, users, CSV import, location consent notice | Manager cannot see another site |
| 2 | Task types, tasks, daily repeat, scheduler, file storage, reference photo, voice notes, audit, bulk approve, 24-hour escalation, leave | Admin creates a new task type without code |
| 3 | Photo, QR, number proof, full geofencing, check-in / end my day, offline queue, 90-day file cleanup | Check-out refused while a task is open |
| 4 | Push reminders, overdue, nudge, call, daily summary, fingerprint unlock, deployment and backups | 11 PM task reminds at 9 PM |
| 5 | Tickets, report a problem, task disputes, damage report | Reported problem unblocks check-out |
| 6 | Rankings, badges, site challenge, employee of the week, kudos, rewards, my progress | Scores match approved work |
| 7 | Delivery, barcode, stock transfer, equipment checks | A short transfer is flagged |
| 8 | Auto-assign, auto-reassign, triggered tasks, spot checks | Ignored task moves to the next person |
| 9 | API keys, webhooks, export, API document, billing connector | A flagged refund shows in audit |

Security and tests are part of every phase. Pilot in one shop and one godown after phase 4.

## 19. Leave, offline, audit and consent rules

1. **Leave:** staff request it in the app, the manager approves. Their tasks go to the manager to reassign, with no points lost and no alarms.
2. **No network:** queue check and photo submissions, upload later. Location proof still needs network.
3. **Slow auditing:** unreviewed after 24 hours escalates to admin.
4. **Disputes:** a rejected task can be raised as a ticket.
5. **Location consent:** a clear notice at first login (India's DPDP Act applies to this data).

## 20. Ideas (not agreed, pick any)

1. Task templates: one tap creates the whole "opening checklist".
2. Tamil and other languages; voice notes on tickets.
3. Announcements with read receipts.
4. Shift handover notes.
5. WhatsApp/SMS fallback when a push is not opened.
6. Dashboard of most-missed tasks and slowest sites.

## KISS

One API server, one database, one mobile app, one web portal; interfaces only where something external may change.
