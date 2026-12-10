# Phase 1: Login, Roles, Sites and Users — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins create sites and users; everyone logs in securely on web or phone; a manager cannot see another site.

**Architecture:** One Next.js app serves both the REST API (`/api/v1`) and the web portal. Code is layered route → service → repository, and services do not import Next.js. An Expo app and the portal share types and one API client from `shared/`.

**Tech Stack:** Node 26, npm workspaces, Next.js 16, Prisma 7.10.1, PostgreSQL 17 (Docker), zod 4, jose, argon2, otplib 13, csv-parse, vitest, Expo SDK 58, Tailwind + shadcn/ui.

**Spec:** `docs/superpowers/specs/2026-12-10-shop-tasks-design.md`

## Global Constraints

- TypeScript `strict`; no `any`. No `console.log`. `@/` imports inside `web/`.
- npm only. `prisma`, `@prisma/client`, `@prisma/adapter-pg` all pinned to exactly `7.10.1` (npm `latest` for `prisma` is an 8.0 release candidate).
- Every API route checks auth first, except login and refresh. Every input is parsed with a zod schema from `shared/`.
- Every async path is handled; route handlers are wrapped in `route()`.
- Errors are always `{ "error": { "code": string, "message": string, "details"?: unknown } }`.
- Secrets only from env: `DATABASE_URL`, `JWT_SECRET` (min 32 chars), `TOTP_ENC_KEY` (64 hex chars), `APP_ORIGIN`, `SEED_ADMIN_NAME`, `SEED_ADMIN_PHONE`, `SEED_ADMIN_PASSWORD`. `.env*` is git-ignored; `.env.example` is committed.
- Access token 15 minutes. Refresh token 30 days of inactivity, replaced on every use, stored as SHA-256 hash. Replaced token stays tolerated for 10 seconds.
- Lockout: 5 wrong passwords or codes → locked 15 minutes. Rate limit: 20 login attempts per minute per IP. Password minimum 8 characters.
- Site radius default 100 m. Roles: `ADMIN`, `MANAGER`, `STAFF`. Site kinds: `SHOP`, `GODOWN`.
- Conventional Commits.

## Review Focus

1. A manager requests another site, or a user of another site, by ID → `404 NOT_FOUND` (not 403, so IDs reveal nothing). *Tasks 6, 7.*
2. Two refreshes fire at once → user stays logged in. An old token replayed after 10 s → all that user's sessions end. *Tasks 3, 9.*
3. Same phone typed as `+91 98765 43210`, `098765-43210`, `9876543210` → one stored form; duplicate refused. *Tasks 2, 7.*
4. CSV with one bad row, or two rows with the same phone → nothing imported, every bad row listed. *Task 8.*
5. The last active admin is deactivated or demoted → `409 LAST_ADMIN`. *Task 7.*

## Not in this phase

Telling the manager about a phone change (needs push, phase 4; it is written to the audit log now). Fingerprint unlock. App integrity checks (phase 3). OpenAPI document and API keys (phase 9). Task import (phase 2).

## File Structure

```
shop-tasks/
  package.json  docker-compose.yml  docker/init.sql  .env.example  .github/workflows/ci.yml
  shared/src/   schemas.ts  phone.ts  api-client.ts  index.ts
  web/prisma/   schema.prisma  seed.ts  migrations/
  web/src/lib/      env.ts  db.ts  errors.ts  http.ts
  web/src/server/   auth/{password,tokens,sessions.repo,sessions,guard,totp,rate-limit}.ts
                    sites/{repo,service}.ts  users/{repo,service}.ts
                    import/service.ts  audit.ts
  web/src/app/api/v1/   auth/*  me/*  sites/*  users/*  import/*
  web/src/app/          login/  onboarding/  (portal)/{sites,users,import}/
  web/tests/        helpers.ts  *.test.ts
  mobile/app/       _layout.tsx  login.tsx  onboarding.tsx  index.tsx
  mobile/lib/       auth.ts
```

---

### Task 1: Project setup and database

**Files:** Create root `package.json` (workspaces `shared`, `web`, `mobile`), `docker-compose.yml`, `docker/init.sql`, `.env.example`, `.gitignore`, CI workflow, `shared/` package (name `@shop/shared`), `web/` (create-next-app: TypeScript, App Router, Tailwind, `src/`, alias `@/*`, npm), `web/prisma/schema.prisma`, `web/prisma.config.ts`, `web/src/lib/{env,db}.ts`, `web/vitest.config.ts`, `web/tests/{helpers,setup.test}.ts`.

**Interfaces — Produces:**
- `db: PrismaClient` from `@/lib/db`, using `PrismaPg`; client generated into `web/src/generated/prisma`.
- `env` from `@/lib/env`: zod-parsed, throws at startup on a missing or short secret.
- `resetDb(): Promise<void>` in `tests/helpers.ts` (truncates all tables).
- `npm test` at root runs all workspaces.
- `web/vitest.config.ts` sets `test.env` with dummy `JWT_SECRET`, `TOTP_ENC_KEY`, `APP_ORIGIN=http://localhost:3000` and the test `DATABASE_URL`, because `env` throws on import without them.

**Schema** (all ids `String @id @default(uuid())`):

| Model | Fields |
|---|---|
| Site | name `@unique`, kind SiteKind, lat Float, lng Float, radiusM Int=100, active Boolean=true |
| User | name, phone `@unique`, passwordHash, role Role, jobTitle?, siteId?, active=true, mustChangePassword=true, consentAt?, failedLogins Int=0, lockedUntil?, totpSecretEnc?, totpEnabledAt?, totpLastStep Int?, createdAt |
| Device | userId `@unique`, deviceId, pushToken? |
| Session | userId, client Client(`WEB`,`MOBILE`), deviceId?, refreshHash, prevRefreshHash?, rotatedAt?, expiresAt, revokedAt?, createdAt |
| AuditLog | actorId?, action, target?, deviceId?, at=now() |

- [ ] **Step 1:** Make sure Docker is running (`systemctl is-active docker` → `active`; if not, ask the user to run `! sudo systemctl start docker`).
- [ ] **Step 2:** In `shop-tasks/`: `git init -b main`, commit `docs/` as `docs: add design and phase 1 plan`, then `git switch -c feat/phase-1`.
- [ ] **Step 3:** Create the workspaces. `docker-compose.yml`: `postgres:17`, host port `5433`; `init.sql` also creates `shoptasks_test`. Run `docker compose up -d`.
- [ ] **Step 4:** Write the failing test `tests/setup.test.ts` (vitest uses the test database, `fileParallelism: false`):

```ts
it("argon2 loads on this Node", async () => {
  const h = await argon2.hash("password1", { type: argon2.argon2id });
  expect(h.startsWith("$argon2id$")).toBe(true);
});
it("audit log cannot be changed or deleted", async () => {
  const row = await db.auditLog.create({ data: { action: "TEST" } });
  await expect(db.auditLog.update({ where: { id: row.id }, data: { action: "X" } })).rejects.toThrow();
  await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
});
```

- [ ] **Step 5:** Run `npm test`. Expected: FAIL.
- [ ] **Step 6:** Add the schema, run `npx prisma migrate dev --name init`, then a second `--create-only` migration `audit_append_only` with a Postgres trigger that raises on `UPDATE` or `DELETE` of `AuditLog`. `resetDb` uses `TRUNCATE`, which the row trigger allows.
- [ ] **Step 7:** Run `npm test`. Expected: 2 passed. CI runs the same against a Postgres service.
- [ ] **Step 8:** Commit `chore: set up workspaces, database and tests`.

---

### Task 2: Phone, password and token helpers

**Files:** Create `shared/src/phone.ts`, `web/src/server/auth/{password,tokens}.ts`, `web/tests/helpers-auth.test.ts`.

**Interfaces — Produces:**
- `normalizePhone(input: string): string | null` → `+91XXXXXXXXXX`, mobile numbers start 6–9.
- `hashPassword(plain: string): Promise<string>`, `verifyPassword(hash: string, plain: string): Promise<boolean>`, `generateTempPassword(): string` (12 chars, `node:crypto`).
- `signAccess(p: { userId: string; sessionId: string }, now?: Date): Promise<string>` (HS256, claims `sub`, `sid`, 15 min), `verifyAccess(token: string, now?: Date): Promise<{ userId: string; sessionId: string } | null>`.
- `newRefreshToken(sessionId: string): string` → `<sessionId>.<32 random bytes base64url>`, `hashToken(t: string): string`.

- [ ] **Step 1:** Write failing tests:

```ts
it.each(["+91 98765 43210", "098765-43210", "9876543210", "919876543210"])(
  "normalises %s", (v) => expect(normalizePhone(v)).toBe("+919876543210"));
it.each(["12345", "5876543210", "abc", ""])("rejects %s", (v) => expect(normalizePhone(v)).toBeNull());
it("verifies only the right password", async () => {
  const h = await hashPassword("correct-horse");
  expect(await verifyPassword(h, "correct-horse")).toBe(true);
  expect(await verifyPassword(h, "wrong")).toBe(false);
});
it("access token expires after 15 minutes", async () => {
  const t0 = new Date("2026-01-01T10:00:00Z");
  const t = await signAccess({ userId: "u", sessionId: "s" }, t0);
  expect(await verifyAccess(t, new Date("2026-01-01T10:14:00Z"))).toEqual({ userId: "u", sessionId: "s" });
  expect(await verifyAccess(t, new Date("2026-01-01T10:16:00Z"))).toBeNull();
});
it("rejects a tampered token", async () => {
  const t = await signAccess({ userId: "u", sessionId: "s" });
  expect(await verifyAccess(t.slice(0, -3) + "abc")).toBeNull();
});
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat: add phone, password and token helpers`.

---

### Task 3: Login, refresh and logout (service)

**Files:** Create `web/src/lib/errors.ts`, `web/src/server/audit.ts`, `web/src/server/auth/{sessions.repo,sessions}.ts`, `web/tests/sessions.test.ts`.

**Interfaces — Consumes:** Task 2.
**Produces:**
- `class AppError extends Error { constructor(code: ErrorCode, message: string, details?: unknown) }` with `status`. `ErrorCode`: `VALIDATION`400, `INVALID_CREDENTIALS`401, `TOTP_REQUIRED`401, `INVALID_TOTP`401, `UNAUTHENTICATED`401, `FORBIDDEN`403, `PASSWORD_CHANGE_REQUIRED`403, `TOTP_SETUP_REQUIRED`403, `CONSENT_REQUIRED`403, `NOT_FOUND`404, `CONFLICT`409, `LAST_ADMIN`409, `ACCOUNT_LOCKED`423, `RATE_LIMITED`429, `INTERNAL`500.
- `audit(e: { actorId?: string; action: string; target?: string; deviceId?: string }): Promise<void>`
- `interface Tokens { accessToken: string; refreshToken: string | null; sessionId: string }`
- `login(i: { phone: string; password: string; client: "WEB" | "MOBILE"; deviceId?: string; totp?: string }, now: Date): Promise<Tokens>`
- `refresh(refreshToken: string, now: Date): Promise<Tokens>`
- `logout(sessionId: string): Promise<void>`, `revokeAllSessions(userId: string, exceptSessionId?: string): Promise<void>`
- `interface SessionsRepo` in `sessions.repo.ts` with its Prisma implementation.
- Test helper `makeUser(over?: Partial<{ role: Role; siteId: string; phone: string; mustChangePassword: boolean; consented: boolean }>): Promise<{ user: User; password: string }>` (defaults: STAFF, password changed, consented).

**Rules:**
- Unknown phone, wrong password and inactive user all give the same `INVALID_CREDENTIALS`. Hash a dummy password for unknown phones so timing matches.
- `MOBILE` requires `deviceId`. A different deviceId from the stored one revokes the user's other MOBILE sessions and audits `DEVICE_REPLACED`. WEB sessions are untouched.
- Refresh: current hash → rotate with a compare-and-swap (`updateMany where refreshHash = old`), extend expiry 30 days. Previous hash within 10 s, or a lost swap → new access token, `refreshToken: null` (caller keeps what it has). Any other hash for a known session → revoke all the user's sessions, audit `REFRESH_REUSE`, `UNAUTHENTICATED`.

- [ ] **Step 1:** Write failing tests. `at(sec)` is `new Date(t0.getTime() + sec * 1000)`; `web(u)` and `mobile(u, deviceId)` build login inputs.

```ts
it("logs in and returns both tokens", async () => {
  const r = await login(web(u), t0);
  expect(r.refreshToken).toBeTruthy();
});
it("same error for wrong password and unknown phone", async () => {
  await expect(login({ ...web(u), password: "nope-nope" }, t0)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  await expect(login({ ...web(u), phone: "+919000000000" }, t0)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
});
it("locks after 5 failures, unlocks after 15 minutes", async () => {
  for (let i = 0; i < 5; i++) await expect(login({ ...web(u), password: "nope-nope" }, t0)).rejects.toThrow();
  await expect(login(web(u), at(60))).rejects.toMatchObject({ code: "ACCOUNT_LOCKED" });
  await expect(login(web(u), at(16 * 60))).resolves.toBeTruthy();
});
it("rotates the refresh token", async () => {
  const a = await login(web(u), t0);
  const b = await refresh(a.refreshToken!, at(60));
  expect(b.refreshToken).not.toBe(a.refreshToken);
});
it("two refreshes at once keep the user logged in", async () => {
  const a = await login(web(u), t0);
  const [x, y] = await Promise.all([refresh(a.refreshToken!, at(60)), refresh(a.refreshToken!, at(60))]);
  const winner = [x, y].filter((r) => r.refreshToken !== null);
  expect(winner).toHaveLength(1);
  await expect(refresh(winner[0].refreshToken!, at(120))).resolves.toBeTruthy();
});
it("replaying an old token after 10s ends every session", async () => {
  const a = await login(web(u), t0);
  const other = await login(web(u), t0);
  const b = await refresh(a.refreshToken!, at(60));
  await expect(refresh(a.refreshToken!, at(75))).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  await expect(refresh(b.refreshToken!, at(80))).rejects.toThrow();
  await expect(refresh(other.refreshToken!, at(80))).rejects.toThrow();
});
it("expires after 30 idle days", async () => {
  const a = await login(web(u), t0);
  await expect(refresh(a.refreshToken!, at(31 * 86400))).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
});
it("a new phone logs out the old phone but not the web", async () => {
  const w = await login(web(u), t0);
  const p1 = await login(mobile(u, "phone-1"), t0);
  await login(mobile(u, "phone-2"), t0);
  await expect(refresh(p1.refreshToken!, at(60))).rejects.toThrow();
  await expect(refresh(w.refreshToken!, at(60))).resolves.toBeTruthy();
  expect(await db.auditLog.count({ where: { action: "DEVICE_REPLACED" } })).toBe(1);
});
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat: add login and rotating refresh sessions`.

---

### Task 4: Auth API, guard and first admin

**Files:** Create `web/src/lib/http.ts`, `web/src/server/auth/{guard,rate-limit}.ts`, routes `api/v1/auth/{login,refresh,logout,change-password}/route.ts`, `api/v1/me/route.ts`, `api/v1/me/consent/route.ts`, `shared/src/schemas.ts`, `web/prisma/seed.ts`, `web/tests/auth-api.test.ts`.

**Interfaces — Consumes:** Task 3.
**Produces:**
- `route<P>(handler: (req: Request, params: P) => Promise<Response>)` — awaits Next's `params`, turns `AppError` and `ZodError` into the error shape, logs anything else and returns `INTERNAL` without details.
- `parseBody<T>(req: Request, schema: z.ZodType<T>): Promise<T>`
- `interface AuthUser { id: string; name: string; role: Role; siteId: string | null; sessionId: string }`
- `requireUser(req: Request, opts?: { roles?: Role[]; allowIncomplete?: boolean }): Promise<AuthUser>`
- Schemas: `loginSchema`, `refreshSchema`, `changePasswordSchema { currentPassword, newPassword }`, type `Me { id, name, phone, role, siteId, mustChangePassword, totpRequired, consentRequired }`.
- Test helpers `request(method: string, path: string, o?: { token?: string; body?: unknown; headers?: Record<string,string> }): Request`, `tokenFor(user, password): Promise<string>`.

**Rules:**
- `loginSchema` passes the phone through `normalizePhone`, so any typed format logs in.
- Token comes from `Authorization: Bearer`, else the `access` cookie.
- The guard reads the session row on **every** request and rejects if revoked, expired or the user is inactive, so deactivation is immediate.
- Unless `allowIncomplete`, throw in this order: `PASSWORD_CHANGE_REQUIRED`, then `CONSENT_REQUIRED`. `me`, `consent`, `change-password`, `logout` allow incomplete.
- WEB login/refresh set `access` and `refresh` cookies (`HttpOnly`, `SameSite=Strict`, `Secure` in production; `refresh` path `/api/v1/auth`) and return no tokens in the body. MOBILE returns them in the body.
- Handlers must work with a plain `Request`: read cookies by parsing `req.headers.get("cookie")` and set them only on the returned `NextResponse`. Do not use `cookies()` from `next/headers` or `req.cookies`.
- A web refresh that yields `refreshToken: null` sets only the `access` cookie and neither sets nor clears `refresh` (two tabs can race).
- Cookie-authenticated non-GET requests, and web login/refresh, require `Origin === APP_ORIGIN`.
- Login rate limit: in-memory per IP, keyed on the **rightmost** `x-forwarded-for` entry (the one our proxy appends; earlier ones are client-controlled). Mark `// ponytail: per-process counter, use a shared store when running more than one server`.
- Change password: verify current, set new, clear `mustChangePassword`, revoke all **other** sessions.
- `seed.ts` creates the admin from `SEED_ADMIN_*` only if no admin exists, with `mustChangePassword: true`.

- [ ] **Step 1:** Write failing tests (call the exported `POST`/`GET` handlers directly):

```ts
it("web login sets httpOnly cookies and hides tokens", async () => {
  const res = await loginPOST(webLogin(u));
  expect(res.headers.getSetCookie().join()).toMatch(/refresh=.*HttpOnly.*SameSite=strict/i);
  expect(await res.json()).not.toHaveProperty("accessToken");
});
it("mobile login returns tokens", async () => {
  expect(await (await loginPOST(mobileLogin(u))).json()).toHaveProperty("refreshToken");
});
it("rejects a cookie POST from another origin", async () => {
  const res = await logoutPOST(request("POST", "/api/v1/auth/logout",
    { headers: { cookie: `access=${token}`, origin: "https://evil.example" } }));
  expect(res.status).toBe(403);
});
it("a deactivated user's token stops working at once", async () => {
  await db.user.update({ where: { id: u.id }, data: { active: false } });
  expect((await meGET(request("GET", "/api/v1/me", { token }))).status).toBe(401);
});
it("blocks until password is changed and consent given", async () => {
  const { user, password } = await makeUser({ mustChangePassword: true, consented: false });
  const token = await tokenFor(user, password);
  const guard = () => requireUser(request("GET", "/api/v1/sites", { token }));
  await expect(guard()).rejects.toMatchObject({ code: "PASSWORD_CHANGE_REQUIRED" });
  await changePasswordPOST(request("POST", "/api/v1/auth/change-password",
    { token, body: { currentPassword: password, newPassword: "new-password-1" } }));
  await expect(guard()).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
  await consentPOST(request("POST", "/api/v1/me/consent", { token }));
  await expect(guard()).resolves.toMatchObject({ id: user.id });
});
it("bad input returns the error shape", async () => {
  const res = await loginPOST(request("POST", "/api/v1/auth/login", { body: {} }));
  expect(res.status).toBe(400);
  expect((await res.json()).error.code).toBe("VALIDATION");
});
it("21st login in a minute from one IP is rate limited, even with a spoofed header", async () => {
  const call = (i: number) => loginPOST(request("POST", "/api/v1/auth/login",
    { body: {}, headers: { "x-forwarded-for": `1.2.3.${i}, 10.0.0.9` } }));
  for (let i = 0; i < 20; i++) expect((await call(i)).status).not.toBe(429);
  expect((await call(20)).status).toBe(429);
});
it("two web tabs refreshing together stay logged in", async () => {
  const login = await loginPOST(webLogin(u));
  const cookie = login.headers.getSetCookie().find((c) => c.startsWith("refresh="))!.split(";")[0];
  const call = () => refreshPOST(request("POST", "/api/v1/auth/refresh",
    { headers: { cookie, origin: "http://localhost:3000" } }));
  const both = await Promise.all([call(), call()]);
  expect(both.map((r) => r.status)).toEqual([200, 200]);
  const set = both.flatMap((r) => r.headers.getSetCookie()).filter((c) => c.startsWith("refresh="));
  expect(set).toHaveLength(1);
  expect(set[0]).not.toMatch(/^refresh=;/);
});
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat: add auth api, guard and admin seed`.

---

### Task 5: Two-step code for admins

**Files:** Create `web/src/server/auth/totp.ts`, routes `api/v1/auth/totp/{setup,confirm}/route.ts`, `web/tests/totp.test.ts`. Modify `sessions.ts`, `guard.ts`.

**Interfaces — Produces:**
- `startTotpSetup(userId: string): Promise<{ secret: string; uri: string }>` (issuer `Shop Tasks`)
- `confirmTotp(userId: string, code: string, now: Date): Promise<void>`
- `checkTotp(user: User, code: string, now: Date): Promise<boolean>`

**Rules:** `otplib` 13 `generateSecret`, `generateURI`, `verify` (returns `{ valid, timeStep }`), `epochTolerance: 30`; store `timeStep` in `totpLastStep` and pass it as `afterTimeStep` so a code works once. Secret encrypted with AES-256-GCM using `TOTP_ENC_KEY`. Login for a user with `totpEnabledAt`: no code → `TOTP_REQUIRED`; bad code → `INVALID_TOTP` and counts toward lockout. An ADMIN without TOTP gets `TOTP_SETUP_REQUIRED` from the guard, checked after password change and before consent. The two setup routes use `allowIncomplete`.

- [ ] **Step 1:** Write failing tests (`admin` has no two-step yet; `enable()` runs setup then confirm with a code for `at(-60)`, and returns the secret):

```ts
it("admin without two-step is blocked until set up", async () => {
  const guard = () => requireUser(request("GET", "/api/v1/sites", { token }));
  await expect(guard()).rejects.toMatchObject({ code: "TOTP_SETUP_REQUIRED" });
  await enable();
  await expect(guard()).resolves.toMatchObject({ id: admin.id });
});
it("login then needs a code", async () => {
  await enable();
  await expect(login(web(admin), t0)).rejects.toMatchObject({ code: "TOTP_REQUIRED" });
  await expect(login({ ...web(admin), totp: "000000" }, t0)).rejects.toMatchObject({ code: "INVALID_TOTP" });
});
it("a code cannot be used twice", async () => {
  const secret = await enable();
  const totp = await generate({ secret, epoch: t0.getTime() / 1000 });
  await login({ ...web(admin), totp }, t0);
  await expect(login({ ...web(admin), totp }, t0)).rejects.toMatchObject({ code: "INVALID_TOTP" });
});
it("secret is not stored in plain text", async () => {
  const secret = await enable();
  expect((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).totpSecretEnc).not.toContain(secret);
});
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run all tests, expect PASS.
- [ ] **Step 5:** Commit `feat: require two-step code for admins`.

---

### Task 6: Sites

**Files:** Create `web/src/server/sites/{repo,service}.ts`, `api/v1/sites/route.ts` (GET, POST), `api/v1/sites/[id]/route.ts` (GET, PATCH), `web/tests/sites.test.ts`. Modify `shared/src/schemas.ts`.

**Interfaces — Produces:**
- `siteSchema { name: 1–80 chars, kind, lat: -90..90, lng: -180..180, radiusM: int 20..1000 default 100 }`, `siteUpdateSchema` = partial plus `active`.
- `listSites(actor: AuthUser)`, `getSite(actor, id)`, `createSite(actor, input)`, `updateSite(actor, id, input)` — all return `Site` (or `Site[]`).

**Rules:** Admin: everything. Manager: list and get own site only; any other site is `NOT_FOUND`. Staff: get own site only; list is `FORBIDDEN`. Create/update: admin only, audited. No delete; set `active: false`. Duplicate name → `CONFLICT`.

- [ ] **Step 1:** Write failing tests:

```ts
it("manager sees only their own site", async () => {
  expect((await listSites(managerA)).map((s) => s.id)).toEqual([siteA.id]);
  await expect(getSite(managerA, siteB.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
});
it("only admin creates sites", async () => {
  await expect(createSite(managerA, input)).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect((await createSite(admin, input)).radiusM).toBe(100);
});
it("duplicate name conflicts", async () => {
  await createSite(admin, input);
  await expect(createSite(admin, input)).rejects.toMatchObject({ code: "CONFLICT" });
});
it("API: manager gets 404 for another site", async () => {
  const res = await siteGET(request("GET", `/api/v1/sites/${siteB.id}`, { token: managerToken }),
    { params: Promise.resolve({ id: siteB.id }) });
  expect(res.status).toBe(404);
});
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat: add sites with role scoping`.

---

### Task 7: Users

**Files:** Create `web/src/server/users/{repo,service}.ts`, `api/v1/users/route.ts` (GET, POST), `api/v1/users/[id]/route.ts` (GET, PATCH), `api/v1/users/[id]/reset-password/route.ts`, `web/tests/users.test.ts`. Modify `shared/src/schemas.ts`.

**Interfaces — Produces:**
- `userCreateSchema { name, phone (transformed by normalizePhone), role, siteId?, jobTitle? }`, `userUpdateSchema` = partial plus `active`.
- `type PublicUser = { id, name, phone, role, siteId, jobTitle, active }` — the only user shape the API returns.
- `listUsers(actor)`, `getUser(actor, id): Promise<PublicUser>`, `createUser(actor, input): Promise<{ user: PublicUser; tempPassword: string }>`, `updateUser(actor, id, input): Promise<PublicUser>`, `resetPassword(actor, id): Promise<{ tempPassword: string }>`

**Rules:** Create, update, reset: admin only. Manager: list/get users of own site; others `NOT_FOUND`. Staff: `FORBIDDEN`. `MANAGER` and `STAFF` require a siteId; `ADMIN` has none. Deactivating, changing role or site, and reset all call `revokeAllSessions`. Reset also sets `mustChangePassword`, clears lockout and two-step. Refuse any change leaving zero active admins (check inside a serializable transaction). Every write is audited.

- [ ] **Step 1:** Write failing tests:

```ts
it("manager cannot see another site's staff", async () => {
  expect((await listUsers(managerA)).every((u) => u.siteId === siteA.id)).toBe(true);
  await expect(getUser(managerA, staffB.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
});
it("never returns secrets", async () => {
  expect(Object.keys(await getUser(admin, staffA.id)).sort())
    .toEqual(["active", "id", "jobTitle", "name", "phone", "role", "siteId"]);
});
it("same phone in another format conflicts", async () => {
  const make = (phone: string) => createUser(admin,
    userCreateSchema.parse({ name: "A", phone, role: "STAFF", siteId: siteA.id }));
  await make("9876543210");
  await expect(make("+91 98765 43210")).rejects.toMatchObject({ code: "CONFLICT" });
});
it("last admin cannot be deactivated or demoted", async () => {
  await expect(updateUser(admin, admin.id, { active: false })).rejects.toMatchObject({ code: "LAST_ADMIN" });
  await expect(updateUser(admin, admin.id, { role: "STAFF", siteId: siteA.id })).rejects.toMatchObject({ code: "LAST_ADMIN" });
});
it("deactivating ends sessions", async () => {
  const s = await login(web(staffA), t0);
  await updateUser(admin, staffA.id, { active: false });
  await expect(refresh(s.refreshToken!, at(60))).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
});
it("admin can create another admin", async () => {
  const r = await createUser(admin, userCreateSchema.parse({ name: "Second", phone: "9123456780", role: "ADMIN" }));
  expect(r.user).toMatchObject({ role: "ADMIN", siteId: null });
});
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat: add user management`.

---

### Task 8: CSV import

**Files:** Create `web/src/server/import/service.ts`, `api/v1/import/{sites,users}/route.ts` (body: `text/csv`), `web/tests/import.test.ts`.

**Interfaces — Consumes:** `siteSchema`, `userCreateSchema`.
**Produces:**
- `importSites(actor, csv: string): Promise<{ created: number }>`
- `importUsers(actor, csv: string): Promise<{ created: number; credentials: { name: string; phone: string; tempPassword: string }[] }>`

**Rules:** Admin only. Columns: sites `name,kind,lat,lng,radiusM`; users `name,phone,role,site,jobTitle` (`site` is the site name). Use `csv-parse/sync`. Max 500 rows, 1 MB. Validate every row first; any problem → `VALIDATION` with `details: { row: number; message: string }[]` (row 2 is the first data row) and nothing is written. Writes happen in one transaction.

- [ ] **Step 1:** Write failing tests:

```ts
it("imports valid users with temp passwords", async () => {
  const r = await importUsers(admin, "name,phone,role,site,jobTitle\nRavi,9876543210,STAFF,Shop A,Loader");
  expect(r.created).toBe(1);
  expect(r.credentials[0].phone).toBe("+919876543210");
});
it("one bad row imports nothing and lists every bad row", async () => {
  await makeUser({ phone: "+919123456780" });
  const csv = [
    "name,phone,role,site,jobTitle",
    "Ok,9876543210,STAFF,Shop A,",
    "Bad,123,STAFF,Shop A,",
    "DupInFile,+91 98765 43210,STAFF,Shop A,",
    "DupInDb,9123456780,STAFF,Shop A,",
    "NoSite,9000000001,STAFF,Nowhere,",
  ].join("\n");
  const before = await db.user.count();
  await expect(importUsers(admin, csv)).rejects.toMatchObject({
    code: "VALIDATION",
    details: expect.arrayContaining([3, 4, 5, 6].map((row) => expect.objectContaining({ row }))) });
  expect(await db.user.count()).toBe(before);
});
it("handles an Excel file with a BOM and blank last line", async () => {
  const csv = "﻿name,kind,lat,lng,radiusM\r\nG1,GODOWN,13.08,80.27,\r\n\r\n";
  expect(await importSites(admin, csv)).toEqual({ created: 1 });
  expect((await db.site.findUniqueOrThrow({ where: { name: "G1" } })).radiusM).toBe(100);
});
it("only admin can import", async () => {
  await expect(importSites(managerA, "")).rejects.toMatchObject({ code: "FORBIDDEN" });
});
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat: add csv import for sites and users`.

---

### Task 9: Shared API client and web portal

**Files:** Create `shared/src/{api-client,index}.ts`, `shared/tests/api-client.test.ts`, `web/src/app/{login,onboarding}/page.tsx`, `web/src/app/(portal)/{layout.tsx,sites/page.tsx,users/page.tsx,import/page.tsx}`. shadcn: `button input label table card select`.

**Interfaces — Produces:**
- `createApiClient(o: { baseUrl: string; fetch: typeof fetch; getAccessToken: () => Promise<string | null>; refresh: () => Promise<boolean>; onSignedOut: () => void }): { request<T>(path: string, init?: RequestInit): Promise<T> }`
- `class ApiError extends Error { code: string; status: number; details?: unknown }`

**Client rules:** On 401 `UNAUTHENTICATED`: call `refresh` once, shared by all waiting requests, then retry once. `refresh` resolving `false` → `onSignedOut`. `refresh` throwing (network down) → rethrow, stay signed in.

**Screens:**
- Login: phone, password; shows the code field after `TOTP_REQUIRED`.
- Onboarding: whichever is pending, in order: new password → two-step setup (QR via the `qrcode` package, plus text secret) → consent notice.
- Sites: table; admin can add and edit (lat/lng typed, or "Use my location").
- Users: table; admin can add, edit, deactivate, reset password. Temp password shown once.
- Import: file picker, row errors listed, credentials downloadable as CSV.
- Manager sees the same tables read-only; STAFF is told to use the phone app.
- Inputs have labels; errors show `error.message`.

Consent text: "This app records your location only when you submit a task or check in, and during a delivery while tracking is shown on screen. Your employer uses it to confirm work was done at the right place."

- [ ] **Step 1:** Write failing tests (the fake fetch returns 401 `UNAUTHENTICATED` until `refresh` has run):

```ts
it("five expired requests cause exactly one refresh", async () => {
  await Promise.all(Array.from({ length: 5 }, () => client.request("/me")));
  expect(refresh).toHaveBeenCalledTimes(1);
});
it("signs out when refresh fails", async () => {
  refresh.mockResolvedValue(false);
  await expect(client.request("/me")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  expect(onSignedOut).toHaveBeenCalled();
});
it("does not refresh on a wrong password", async () => {
  fetchMock.mockResolvedValue(Response.json({ error: { code: "INVALID_CREDENTIALS", message: "x" } }, { status: 401 }));
  await expect(client.request("/auth/login")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  expect(refresh).not.toHaveBeenCalled();
});
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement the client. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Build the screens.
- [ ] **Step 6:** Verify: `npm run build -w web` succeeds. With `npm run dev -w web` and a seeded admin, in a browser: log in → onboarding → add a shop and a godown → add a manager → log in as the manager and see only that site.
- [ ] **Step 7:** Commit `feat: add web portal for sites and users`.

---

### Task 10: Mobile app login

**Files:** Create `mobile/` (create-expo-app, expo-router), `mobile/lib/auth.ts`, `mobile/lib/auth.test.ts`, `mobile/app/{_layout,login,onboarding,index}.tsx`, `mobile/.env.example` (`EXPO_PUBLIC_API_URL`). Install with `npx expo install expo-secure-store expo-crypto`.

**Interfaces — Consumes:** `createApiClient`, `Me`, `loginSchema`.
**Produces:** `signIn(phone: string, password: string, totp?: string): Promise<void>`, `signOut(): Promise<void>`, `refreshSession(): Promise<boolean>`, `api` (configured client).

**Rules:** Tokens only in SecureStore, under keys `accessToken`, `refreshToken`, `deviceId`. `deviceId` is `randomUUID()` created once. If refresh returns `refreshToken: null`, keep the stored one. A network failure during refresh throws and does **not** sign the user out; only an `UNAUTHENTICATED` reply returns `false` and clears tokens. Screens: login, onboarding (password, two-step for admins as text secret, consent with the same text as Task 9), home showing name, role, site and Log out.

- [ ] **Step 1:** Write failing tests (vitest; `store` is a `Map` standing in for SecureStore, `fetchMock` replaces `fetch`):

```ts
it("keeps the old refresh token when the server sends null", async () => {
  store.set("refreshToken", "r1");
  fetchMock.mockResolvedValue(Response.json({ accessToken: "a2", refreshToken: null }));
  expect(await refreshSession()).toBe(true);
  expect(store.get("refreshToken")).toBe("r1");
});
it("stays signed in when the network is down", async () => {
  store.set("refreshToken", "r1");
  fetchMock.mockRejectedValue(new TypeError("Network request failed"));
  await expect(refreshSession()).rejects.toThrow();
  expect(store.get("refreshToken")).toBe("r1");
});
it("clears tokens when the server says unauthenticated", async () => {
  store.set("refreshToken", "r1");
  fetchMock.mockResolvedValue(Response.json({ error: { code: "UNAUTHENTICATED", message: "x" } }, { status: 401 }));
  expect(await refreshSession()).toBe(false);
  expect(store.has("refreshToken")).toBe(false);
});
it("sends the same deviceId on every login", async () => {
  fetchMock.mockImplementation(async () => Response.json({ accessToken: "a", refreshToken: "r" }));
  await signIn("9876543210", "password1");
  await signIn("9876543210", "password1");
  const ids = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).deviceId);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
});
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement `auth.ts`. **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Build the screens; `npx tsc --noEmit -p mobile` passes. `npm ls react` shows one version across `web` and `mobile`; if not, follow Expo's monorepo guide (look it up in Context7).
- [ ] **Step 6:** Verify on a phone with Expo Go (`EXPO_PUBLIC_API_URL` = this computer's LAN address): log in as staff, change password, accept consent, close and reopen the app, still logged in.
- [ ] **Step 7:** Commit `feat: add mobile login`.

---

KISS: one server serves both API and portal, and one shared client serves both apps.
