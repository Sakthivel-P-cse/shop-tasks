# Phase 6: Rankings, Badges and Rewards — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Before executing, check consumed names against `main`; earlier phases may have changed them.
> **Read `conventions.md` first** — it lists the names that exist in the code.

**Goal:** Fair rankings of people and sites, with badges, challenges, kudos and rewards.

**Architecture:** A `ranking` module that calculates from task runs when asked. Only kudos and redemptions are stored as points.

**Spec:** §9, §13

## Global Constraints

- All earlier constraints apply.
- Approved on time 10, approved late 5, missed 0.
- Score = points earned ÷ (10 × counted runs). Minimum 10 counted runs to be ranked.
- Counted: approved runs, plus runs past deadline that are `OVERDUE` or `FAILED`. Not counted: `EXCUSED`, `SUBMITTED` awaiting review, leave days.
- Weeks are Monday–Sunday IST; months are calendar months IST.
- Rankings expose only name, site, rank, score.
- Kudos 1–10 points, max 30 per sender per week (my choice). Kudos count for rewards, not ranking.

**Consumes:** Phase 2 `TaskRun`, `istDate`, `isOnLeave`, `notify`, `Job`.

## Review Focus

1. Two redemptions at once must not spend more points than the balance. *Task 4.*
2. A week of approved leave does not lower anyone's score. *Task 1.*
3. One perfect task does not put someone first. *Task 1.*
4. A late reviewer: on-time is judged by submission time, not approval time. *Task 1.*
5. The Monday announcement job runs many times → one announcement. *Task 3.*

## Refinements

These are requirements of the tasks they name.

- **Task 1:** only active `STAFF` are ranked. Managers and admins are not (my choice).
- **Task 1:** after a rejection, the time of the new submission decides on-time or late.
- **Task 1:** the review screen says that a `FAILED` task scores 0 unless the manager excuses it, so blocked staff are not punished by accident.
- **Task 2:** a badge, once earned, stays even if the streak later breaks.
- **Task 4:** a reward made inactive cannot be redeemed; already pending requests keep their stored cost.

---

### Task 1: Scoring and rankings

**Files:** `web/src/server/ranking/{score,rankings}.ts`, `api/v1/rankings/route.ts`, `web/tests/score.test.ts`
**Produces:** `pointsFor(run): 0 | 5 | 10 | null` (null = not counted), `rankPeople(period: { from: string; to: string }, taskTypeId?: string)`, `rankSites(period)`, `streak(userId, today: string): Promise<number>`.
**Rules:** Tie → more counted runs, then name. Site score = average of its ranked people. Streak = consecutive days with every run on time; days with no runs do not break it.

- [ ] Write failing tests:

```ts
const due = new Date("2026-01-01T17:30:00Z");
const run = (status: RunStatus, submittedAt?: Date) => ({ status, dueAt: due, submittedAt });
expect(pointsFor(run("APPROVED", new Date("2026-01-01T17:00:00Z")))).toBe(10);
expect(pointsFor(run("APPROVED", new Date("2026-01-01T18:00:00Z")))).toBe(5);
expect(pointsFor(run("OVERDUE"))).toBe(0);
expect(pointsFor(run("FAILED"))).toBe(0);
expect(pointsFor(run("EXCUSED"))).toBeNull();
expect(pointsFor(run("SUBMITTED", due))).toBeNull();
```

Plus: 9 perfect runs → unranked, 10 → ranked at 100; response keys are exactly `name, rank, score, site`.

- [ ] Run (FAIL), implement, run (PASS), commit `feat: add rankings`.

### Task 2: Badges and site challenge

**Files:** schema, `web/src/server/ranking/{badges,challenge}.ts`, `jobs/badges.ts`, tests
**Produces:** Models `Badge { userId, kind, earnedAt; @@unique([userId, kind]) }`, `Challenge { name, startDate, endDate, targetPercent }`; badge kinds `STREAK_7`, `STREAK_30`, `ONTIME_100`; `challengeStandings(id)`.
**Rules:** Challenge compares sites on on-time percentage between its dates; admin creates it.
- [ ] Tests: 7-day streak awards once; standings ordered, target marked as met. Commit `feat: add badges and challenges`.

### Task 3: Employee of the week

**Files:** `jobs/employee-of-week.ts` + test
**Rules:** Monday 09:00 IST, top ranked of the previous week; notify everyone; `dedupeKey` `eow:<monday>`. Nobody ranked → no announcement.
- [ ] Tests, implement, commit `feat: announce employee of the week`.

### Task 4: Kudos and rewards

**Files:** schema, `web/src/server/ranking/{kudos,rewards}.ts`, `api/v1/{kudos,rewards,redemptions}/*`, `web/tests/rewards.test.ts`
**Produces:** Models `Reward { name, cost Int, active }`, `PointEntry { userId, points Int, source KUDOS, byId, message, at }`, `Redemption { userId, rewardId, cost, status PENDING|APPROVED|REJECTED, decidedById? }`; `balance(userId)`, `giveKudos(actor, userId, points, message, now)`, `redeem(actor, rewardId)`, `decideRedemption(actor, id, approve)`.
**Rules:** Balance = all task points + kudos − pending and approved redemptions. `redeem` locks the user row (`SELECT … FOR UPDATE`), then checks and inserts in one transaction. Manager gives kudos to own site, never to self.
- [ ] Tests: balance 100, two parallel redemptions of 60 → one succeeds; rejected redemption restores balance; 31st kudos point in a week → `CONFLICT`; self-kudos → `FORBIDDEN`. Implement, commit `feat: add kudos and rewards`.

### Task 5: Screens

**Files:** `web/src/app/(portal)/{rankings,rewards,challenges}/*`, `mobile/app/{rankings,rewards,progress}.tsx`
Top 3 highlighted, week/month and task-type filters, site tab, badges, my weekly trend (last 8 weeks), reward shop, approval list (admin). Load the `dataviz` skill before the trend chart.
- [ ] Verify scores on screen match a hand count for one person. Commit `feat: add ranking screens`.

---

**Done when:** scores match approved work, and points cannot be overspent.

KISS: scores are calculated from tasks, so there is nothing to keep in sync.
