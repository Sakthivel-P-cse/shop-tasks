# Phase 3: Proof, Geofencing and Check-in — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Before executing, check consumed names against `main`; earlier phases may have changed them.
> **Read `conventions.md` first** — it lists the names that exist in the code.

**Goal:** Tasks need real proof, location is hard to fake, and staff cannot end the day with open tasks.

**Architecture:** A `proof` module with one checker per proof kind; the server alone decides. The phone only collects evidence.

**Tech Stack:** `expo-camera`, `expo-location`, `expo-sqlite`, `@expo/app-integrity`, `qrcode`. **A development build replaces Expo Go from this phase.**

**Spec:** §5, §10, §19

## Global Constraints

- All earlier constraints apply.
- Default radius 100 m per site. Reject when `accuracyM > radiusM`. Reject when `mocked` is true.
- One-time code lives 2 minutes, single use, bound to one user and one purpose.
- Time is always server time.
- Location proof is never queued offline.
- Proof photos: max 5 MB, private, deleted after 90 days.

**Consumes:** Phase 1 `requireUser`, `AppError`, `route`, `audit`. Phase 2 `storage`, `newFileKey`, `TaskRun`, `Step`, `ProofKind`, `submitRun`, `failRun`, `excuseRun`, `notify`, `Job`, `istDate`, `isOnLeave`.

## Review Focus

1. A one-time code reused, older than 2 minutes, or issued to someone else → refused. *Task 2.*
2. GPS accuracy of 150 m on a 100 m site → refused even if the point is inside. *Task 1.*
3. The offline queue sends the same submission twice → stored once, both calls succeed. *Task 6.*
4. "End my day" with one open task → refused, naming it. *Task 5.*
5. The same photo submitted for a second task → refused. *Task 3.*

## Refinements

These are requirements of the tasks they name.

- **Task 2:** a one-time code for a run is issued only to that run's assignee.
- **Task 2:** new env `QR_SECRET` (min 32 chars).
- **Task 3:** Phase 2's `Storage` has no way to read a file. Add `read(key: string): Promise<Buffer>`. Reject anything whose first bytes are not JPEG or PNG, and any key not under `proof/<submitter id>/`.
- **Task 3:** `upload-url` for proof photos is allowed only to the run's assignee, while the run is open.
- **Task 3:** a refused submission still uses up its code; the app asks for a new one before each try.
- **Task 5:** check-in is refused on approved leave and for users with no site. Checking in twice returns the existing shift. `endDay` without a check-in → `CONFLICT`.
- **Task 6:** copy a queued photo into the app's own storage, or the phone may delete it before upload.
- **Task 8:** add camera and location permission texts to `app.json`. The site form warns when the radius is under 50 m, because indoor GPS is rarely that precise.

### Carried over from the Phase 1 review (must land before the Phase 4 pilot)

- **A lost refresh reply logs people out.** If the server rotates the refresh token but the phone never gets the reply (weak signal), the next refresh about 15 minutes later looks like theft: every session ends, web included, and a false `REFRESH_REUSE` is audited. Write the failing test first (rotate, drop the reply, present the old token at +15 min → still logged in). One possible fix: if the replacement token has never been used, rotate again instead of revoking.
- **Refresh does not check the device.** For mobile sessions, require the same `deviceId` that logged in.

---

### Task 1: Location check

**Files:** `web/src/server/proof/location.ts`, `web/tests/location.test.ts`
**Produces:** `distanceM(a: LatLng, b: LatLng): number` (haversine), `checkLocation(reading: { lat: number; lng: number; accuracyM: number; mocked: boolean }, target: { lat: number; lng: number; radiusM: number }): { ok: true } | { ok: false; reason: "MOCKED" | "INACCURATE" | "OUT_OF_RANGE" }` (checked in that order).

- [ ] Write failing tests, implement, commit `feat: add geofence check`.

```ts
const shop = { lat: 13.0827, lng: 80.2707, radiusM: 100 };
const at = (latOffset: number, o = {}) => ({ lat: shop.lat + latOffset, lng: shop.lng, accuracyM: 10, mocked: false, ...o });
expect(checkLocation(at(0.0005), shop)).toEqual({ ok: true });                       // ~56 m
expect(checkLocation(at(0.0015), shop)).toEqual({ ok: false, reason: "OUT_OF_RANGE" }); // ~167 m
expect(checkLocation(at(0, { accuracyM: 150 }), shop)).toEqual({ ok: false, reason: "INACCURATE" });
expect(checkLocation(at(0, { mocked: true }), shop)).toEqual({ ok: false, reason: "MOCKED" });
expect(checkLocation(at(0, { accuracyM: Number.NaN }), shop).ok).toBe(false);
```

### Task 2: One-time codes and shop QR

**Files:** schema, `web/src/server/proof/{nonce,site-qr}.ts`, `api/v1/proof/nonce/route.ts`, `api/v1/sites/[id]/qr/route.ts`, `web/src/app/(portal)/sites/[id]/qr/page.tsx`, `web/tests/nonce.test.ts`
**Produces:** `issueNonce(userId: string, purpose: string, now: Date): Promise<string>` (purpose = run id or `"CHECKIN"`), `consumeNonce(nonce: string, userId: string, purpose: string, now: Date): Promise<boolean>`, `siteQrCode(siteId: string, now: Date): string`, `verifySiteQr(siteId: string, code: string, now: Date): boolean`.
**Rules:** Nonce stored hashed; consumed with a compare-and-swap. QR = HMAC(`QR_SECRET`, siteId + 30-second window); current and previous window accepted. QR page is for admin/manager and refreshes itself.

- [ ] Tests: consume once true, twice false; at 121 s false; other user false; other purpose false; QR valid at +45 s, invalid at +61 s, invalid for another site. Implement, commit `feat: add one-time codes and shop qr`.

### Task 3: Submitting with proof

**Files:** schema, `web/src/server/proof/{checker,check,photo,location-checker,qr,number,submit}.ts`, `api/v1/runs/[id]/{upload-url,submit}/route.ts`, `web/tests/submit-proof.test.ts`
**Produces:**
- `interface ProofChecker { kind: ProofKind; check(evidence: Evidence, ctx: ProofContext): Promise<{ ok: boolean; reason?: string }> }`, `checkers: Partial<Record<ProofKind, ProofChecker>>`
- Model `Proof { runId, step Int, kind, photoKey?, photoHash? unique, lat?, lng?, accuracyM?, number?, results Json, createdAt }`
- Model `ProofAttempt { runId, userId, reason, lat?, lng?, at }` (failures)
- `submitProof(actor, runId, input: { submissionId: string; nonce: string; steps: Evidence[] }, now)` replaces the Phase 2 check-only path.

**Rules:** Every proof in every step must pass, else nothing is saved except a `ProofAttempt`. Location target = task's `targetLat/Lng`, else the site's. Server downloads the uploaded photo and stores its SHA-256; a seen hash is refused. A new proof kind later means one new checker, no change to `submit.ts`. `OTP` stays unsupported until Phase 7.

- [ ] Tests: photo + location pass → `SUBMITTED`; outside radius → run stays `PENDING` and one `ProofAttempt`; missing required proof → `VALIDATION`; reused photo hash → `CONFLICT`; nonce reused → `FORBIDDEN`. Implement, commit `feat: verify task proof`.
- [ ] Manager sees failed attempts on the board and proofs (signed URLs) in review. Tests: other site's manager cannot get the URL. Commit `feat: show proof to auditors`.

### Task 4: App integrity check (switchable)

**Precondition (user):** decide store or file install; create Google Cloud + Play Console and Apple developer accounts. Skip this task until then; everything else works without it.

**Files:** `web/src/server/proof/integrity.ts`, `mobile/lib/integrity.ts`
**Produces:** `interface IntegrityVerifier { verify(token: string, nonce: string, platform: "android" | "ios"): Promise<boolean> }`, env `INTEGRITY_REQUIRED` (default `false`).
**Rules:** Look up `@expo/app-integrity` and Google/Apple server verification in Context7 before writing. When required, location submissions without a valid token are refused. When a device reports App Attest unsupported, flag the proof for manual review instead of refusing.

- [ ] Tests with a fake verifier: required + invalid → refused; not required → accepted. Commit `feat: add app integrity check`.

### Task 5: Check-in and end my day

**Files:** schema, `web/src/server/shifts/service.ts`, `api/v1/shifts/{check-in,end-day,[userId]/force-out}/route.ts`, `web/tests/shifts.test.ts`
**Produces:** Model `Shift { userId, siteId, date, checkInAt, checkOutAt?, forcedById?, reason?, incomplete Boolean; @@unique([userId, date]) }`, `checkIn(actor, input: { nonce: string; location: Reading }, now)`, `openRuns(userId, date)`, `endDay(actor, now)`, `forceCheckOut(actor, userId, reason, now)`, `isCheckedIn(userId, now): Promise<boolean>`, Job `close-stale-shifts`.

**Rules:** Check-in needs the geofence. `endDay` refuses with `CONFLICT` and `details: { runs: [{ id, title }] }` while any run due today or earlier is `PENDING`, `IN_PROGRESS` or `OVERDUE`. "Can't do this" (`failRun`, with reason) and manager force check-out both unblock it, so this works before tickets exist. A shift still open at midnight is closed as `incomplete` and the manager notified.

- [ ] Write failing tests:

```ts
it("cannot end the day with an open task", async () => {
  await expect(endDay(staff, evening)).rejects.toMatchObject({ code: "CONFLICT", details: { runs: [expect.objectContaining({ id: run.id })] } });
});
it("failing with a reason unblocks", async () => {
  await failRun(staff, run.id, "printer broken");
  await expect(endDay(staff, evening)).resolves.toBeTruthy();
});
it("only own-site manager can force check-out, with a reason", async () => {
  await expect(forceCheckOut(managerB, staff.id, "emergency", evening)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(forceCheckOut(managerA, staff.id, "", evening)).rejects.toMatchObject({ code: "VALIDATION" });
});
```

- [ ] Run (FAIL), implement, run (PASS), commit `feat: add check-in and end of day`.

### Task 6: Offline queue

**Files:** `mobile/lib/queue.ts` + test, modify `submit.ts` (idempotency)
**Produces:** model `Submission { id (the client submissionId), runId, userId }`; `enqueue(item)`, `flush(): Promise<void>`.
**Rules:** Only check, photo and number steps may queue. A repeated `submissionId` from the same user returns success without writing. A queued item gets a fresh nonce at send time. `submittedAt` is when the server receives it. A permanent refusal (4xx) removes it and tells the user.

- [ ] Tests: same `submissionId` twice → one `Proof`; network error keeps the item; 400 removes it; a run with a location step refuses to queue. Implement, commit `feat: queue submissions offline`.

### Task 7: 90-day cleanup

**Files:** `web/src/server/jobs/retention.ts` + test
- [ ] Job deletes proof photos and voice notes older than 90 days from storage and clears the keys; the proof record stays. Test with fake storage: 89 days kept, 91 deleted, running twice is harmless. Commit `feat: delete old files`.

### Task 8: Mobile screens

**Files:** `mobile/app/{task/[id],checkin}.tsx`, `mobile/lib/{camera,location}.ts`
Camera only (no gallery picker), QR scan with `CameraView` `onBarcodeScanned`, location at highest accuracy, number input, check-in button, "End my day" listing blockers. Clear messages for each refusal reason ("Move near a window and retry").
- [ ] Build a development build (`npx expo run:android`). Verify on a real phone: submit inside the site succeeds; from outside refused; with a fake-GPS app refused; offline photo task uploads after reconnect. Commit `feat: add proof capture`.

---

**Done when:** mock location and out-of-radius submissions are refused, and check-out is refused while a task is open.

KISS: one checker per proof kind, all judged in one place on the server.
