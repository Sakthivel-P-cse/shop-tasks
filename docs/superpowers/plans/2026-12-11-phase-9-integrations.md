# Phase 9: Integrations and Billing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Before executing, check consumed names against `main`; earlier phases may have changed them.
> **Read `conventions.md` first** — it lists the names that exist in the code.

**Goal:** Other systems can connect, data can be exported, and bills can be audited.

**Architecture:** An `integrations` module: API keys, webhooks, export, and a billing connector interface with a CSV implementation.

**Spec:** §8, §14

## Global Constraints

- All earlier constraints apply.
- API keys are stored hashed, shown once, and limited by scope.
- Webhooks are signed `X-Signature: sha256=<HMAC of body>`, sent to HTTPS public addresses only, retried after 1 m, 5 m, 30 m, 2 h, 12 h.
- Billing is read-only: we never write to the billing system. A bill with a known external ID changes nothing unless its type changed (e.g. cancelled).

**Consumes:** Phase 1 `requireUser`, `audit`, `route`. Phase 2 `Job`, `notify`. Phase 8 `emit`.

## Review Focus

1. A key with `tasks:read` calling a bill upload → `FORBIDDEN`. *Task 1.*
2. A webhook pointed at `localhost` or a private address → refused (also after DNS resolves). *Task 2.*
3. The same bill file uploaded twice → no duplicates. *Task 5.*
4. A name starting with `=` in an export does not run as a spreadsheet formula. *Task 3.*
5. One bad row in a bill file → nothing imported, rows listed. *Task 5.*

## Refinements

These are requirements of the tasks they name.

- **Task 1:** limit each API key to 60 requests a minute.
- **Task 2:** check the resolved IP address and connect to that same address, so a name cannot change between check and send. The signing secret is shown once.
- **Task 3:** an export covers at most 92 days and 10,000 rows; say so when it is cut off.
- **Task 5:** a bill creates a delivery task only if it carries delivery details: add `BillInput.delivery?: { phone: string; address: string; lat: number; lng: number }`. Without this every sale would create a delivery.
- **Task 5:** a bill naming an unknown site is a row error.
- **Task 5:** bills sent through the API have no user as actor; audit them with the key's name.

---

### Task 1: API keys

**Files:** schema `ApiKey { name, prefix unique, hash, scopes String[], revokedAt?, lastUsedAt? }`, `web/src/server/integrations/api-keys.ts`, `api/v1/ext/{runs,users,bills}/route.ts`, admin page, test
**Produces:** `createApiKey(actor, name, scopes): Promise<{ key: string }>`, `requireApiKey(req, scope: "tasks:read" | "users:read" | "bills:write"): Promise<{ id: string }>`.
- [ ] Tests: key not stored in plain text; wrong scope → 403; revoked → 401. Implement, commit `feat: add api keys`.

### Task 2: Webhooks

**Files:** schema `Webhook { url, secretEnc, events String[], active }`, `WebhookDelivery { webhookId, eventId, body, attempts, nextAt, doneAt?; @@unique([webhookId, eventId]) }`, `web/src/server/integrations/webhooks.ts`, `jobs/webhooks.ts`, test
**Produces:** `publish(event: "task.submitted" | "task.approved" | "delivery.updated" | "ticket.updated", eventId: string, data: object)`.
**Rules:** Body includes `eventId` so receivers can ignore repeats. No redirects followed. 10-second timeout.
- [ ] Tests: signature verifies; 500 retried on schedule and stops after 5; private addresses refused; same `eventId` queued once. Implement, commit `feat: add webhooks`.

### Task 3: Export

**Files:** `web/src/server/integrations/export.ts`, `api/v1/export/[list]/route.ts`, Export buttons
**Produces:** `toCsv(rows): string` using `csv-stringify`; lists: users, runs, tickets, shifts, rankings, bills; date range filter.
**Rules:** Same site scoping as on screen. Prefix `'` to cells starting with `= + - @`. Excel opens CSV, so no `.xlsx` writer.
- [ ] Tests: manager export holds own site only; `=1+1` is escaped; no password fields. Implement, commit `feat: add csv export`.

### Task 4: API document

**Files:** `web/scripts/openapi.ts`, `docs/api.json`
- [ ] Generate OpenAPI for `/api/v1/ext/*` from the shared zod schemas (check zod 4 `z.toJSONSchema` in Context7). Test: every `ext` route appears. Commit `docs: add api reference`.

### Task 5: Billing connector (CSV)

**Files:** schema, `web/src/server/billing/{connector,csv-connector,import,flags}.ts`, `api/v1/billing/upload/route.ts`, web audit page, `User.billingUserId`, test
**Produces:**
- `interface BillingConnector { parse(input: string): BillInput[] }`
- `BillInput = { externalId: string; site: string; billingUserId: string; amount: number; discount: number; type: "SALE" | "CANCELLED" | "REFUND"; billedAt: Date; paymentMode: "CASH" | "OTHER" }`
- Model `BillRecord { externalId unique, siteId, userId?, amountPaise Int, discountPaise Int, type, billedAt, flags String[], reviewedById? }`
- `importBills(actor, bills, now)`, `flagsFor(bill, settings): string[]`

**Rules:** Money stored in paise. Flags: `CANCELLED`, `REFUND`, `HIGH_DISCOUNT` (over 20% of amount + discount), `OUT_OF_HOURS` (outside 07:00–23:00 IST), `CASH_MISMATCH` (delivery cash differs). New sale emits `BILL_CREATED`.

- [ ] Write failing tests:

```ts
const base = { amount: 1000, discount: 0, type: "SALE" as const, billedAt: ist("2026-01-01", "12:00") };
expect(flagsFor(base, settings)).toEqual([]);
expect(flagsFor({ ...base, type: "REFUND" }, settings)).toContain("REFUND");
expect(flagsFor({ ...base, amount: 700, discount: 300 }, settings)).toContain("HIGH_DISCOUNT");
expect(flagsFor({ ...base, billedAt: ist("2026-01-01", "23:30") }, settings)).toContain("OUT_OF_HOURS");
```

Plus: same file twice → same record count; one bad row → nothing written; unknown billing user → imported with no user and listed for mapping.

- [ ] Run (FAIL), implement, run (PASS), commit `feat: import and audit bills`.

### Task 6: Connector for your billing software — **BLOCKED**

Needs the billing software's name and how it shares data (API, webhook or export file). It will be one new class implementing `BillingConnector`; nothing else changes.

---

**Done when:** a refund in an uploaded bill file shows up flagged in the audit screen.

KISS: CSV works with almost any billing software, so a custom connector waits until it is needed.
