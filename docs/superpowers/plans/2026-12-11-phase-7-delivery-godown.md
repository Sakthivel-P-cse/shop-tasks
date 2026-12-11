# Phase 7: Delivery and Godown — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Before executing, check consumed names against `main`; earlier phases may have changed them.
> **Read `conventions.md` first** — it lists the names that exist in the code.

**Goal:** Deliveries with customer OTP and live position; godown barcode scanning, stock transfers and equipment checks.

**Architecture:** All built on task types. New pieces: step-by-step submission, an OTP checker, position updates and a transfer record.

**Spec:** §6, §11

**Precondition (user):** pick an SMS provider for customer OTPs. Until then a development sender is used and OTP cannot go live.

## Global Constraints

- All earlier constraints apply.
- OTP: 6 digits, stored hashed, 5 attempts, expires with the end of the day.
- Position is sent only while the delivery screen is open and the run is `IN_PROGRESS`, every 30 seconds, with a visible indicator (my choice: no background tracking, which needs Play Store review).
- Positions are deleted after 7 days.

**Consumes:** Phase 3 `submitProof`, `ProofChecker`, `checkers`, `checkLocation`. Phase 2 `TaskType`, `Task`, `TaskRun`, `materializeRuns`, `notify`.

## Review Focus

1. Sixth OTP guess is refused even if correct. *Task 2.*
2. A drop submitted before pick-up → refused. *Task 1.*
3. Position posted after delivery is complete → refused. *Task 3.*
4. Shop receives fewer items than sent → flagged to admin. *Task 5.*
5. Receive step submitted by someone at the sending site → refused. *Task 5.*

## Refinements

These are requirements of the tasks they name.

- **Task 1:** also add `Task.address`; the new-task form needs address, customer phone, map point and cash due.
- **Task 2:** model `DeliveryOtp { runId unique, hash, expiresAt, attempts, sentAt, sends }`. Resend allowed 60 s apart, at most 3 times. Count attempts with an atomic increment so parallel guesses cannot exceed 5.
- **Task 2:** if the customer cannot give a code, the agent marks the delivery failed with a reason; there is no bypass.
- **Task 2:** OTP and drop steps are never queued offline.
- **Task 3:** the phone app shows "Your location is being shared" for as long as positions are sent.
- **Task 5:** test that no API response to the receiver contains the sent quantity.

---

### Task 1: Step-by-step submission

**Files:** modify `web/src/server/proof/submit.ts`, `api/v1/runs/[id]/steps/[n]/route.ts`, test
**Produces:** `submitStep(actor, runId, stepIndex, input, now)`.
**Rules:** Steps in order; each passes all its proofs; first step sets `IN_PROGRESS`, last sets `SUBMITTED`. A step may target the task's own point (`targetLat/Lng`) or the site: add `target: "SITE" | "TASK"` to `Step`.
- [ ] Tests: step 2 before 1 → `CONFLICT`; repeat step 1 → no duplicate; drop location checked against the customer point. Implement, commit `feat: submit tasks step by step`.

### Task 2: Customer OTP

**Files:** `web/src/server/delivery/otp.ts`, `web/src/server/proof/otp.ts`, `web/src/server/notify/sms.ts`, test
**Produces:** `interface SmsSender { send(phone: string, text: string): Promise<void> }`, `sendDeliveryOtp(runId, now)`, `otpChecker: ProofChecker`. Add `Task.customerPhone`, `Task.cashDue`.
**Rules:** Sent when pick-up completes. Customer phone shown only to the assignee and managers. Cash entered (`NUMBER`) differing from `cashDue` flags the run for review.
- [ ] Tests: right code passes once; wrong code counts; after 5 wrong the right one fails; cash mismatch sets the flag. Implement, commit `feat: confirm delivery with otp`.

### Task 3: Live position

**Files:** schema `Position { runId, lat, lng, accuracyM, at }`, `api/v1/runs/[id]/position/route.ts`, `jobs/retention.ts`, `web/src/app/(portal)/deliveries/page.tsx`, `mobile/app/delivery/[id].tsx`
**Rules:** Only the assignee posts, only while `IN_PROGRESS`, only for task types with `trackLocation`. Manager of that site sees the latest point and a maps link.
- [ ] Tests: each refusal; 8-day-old positions deleted. Implement, commit `feat: show delivery position`.

### Task 4: Barcode scanning

**Files:** `mobile/lib/camera.ts`, `web/src/server/proof/qr.ts`
**Rules:** The `QR` proof also reads EAN-13, EAN-8, Code 128 and stores the scanned value; a task may require an expected value.
- [ ] Tests: wrong code → refused; no expected value → value stored. Verify with a real product. Commit `feat: scan barcodes`.

### Task 5: Stock transfer

**Files:** schema, `web/src/server/transfers/service.ts`, `api/v1/transfers/*`, web and mobile screens, test
**Produces:** Models `Transfer { fromSiteId, toSiteId, status DISPATCHED|RECEIVED|MISMATCH, createdById }`, `TransferItem { transferId, code, name, sent Int, received Int? }`; `createTransfer(actor, input, now)`, `receiveTransfer(actor, id, items, now)`.
**Rules:** Creating a transfer makes a dispatch run at the sender; submitting it makes a receive run at the destination. The receiver does not see sent quantities (blind count). Any difference → `MISMATCH`, notify admins and both managers.

- [ ] Write failing tests:

```ts
it("flags a short delivery", async () => {
  const r = await receiveTransfer(shopStaff, t.id, [{ code: "A1", received: 9 }], now); // sent 10
  expect(r.status).toBe("MISMATCH");
});
it("sender cannot receive", async () => {
  await expect(receiveTransfer(godownStaff, t.id, items, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
});
it("cannot receive twice", async () => {
  await receiveTransfer(shopStaff, t.id, items, now);
  await expect(receiveTransfer(shopStaff, t.id, items, now)).rejects.toMatchObject({ code: "CONFLICT" });
});
```

- [ ] Run (FAIL), implement, run (PASS), commit `feat: add stock transfers`.

### Task 6: Equipment checks

**Files:** schema (`repeat` adds `WEEKLY`, `MONTHLY`), `materializeRuns`, seed
**Rules:** Weekly on the start date's weekday; monthly on its day, or the month's last day if shorter. Seed task types: Fire extinguisher, Freezer, Vehicle.
- [ ] Tests: start 31 Jan → run on 28 Feb; weekly does not run the next day. Commit `feat: add weekly and monthly tasks`.

---

**Done when:** a delivery completes with an OTP and a short transfer is flagged.

KISS: delivery and transfers are ordinary tasks with a few extra fields.
