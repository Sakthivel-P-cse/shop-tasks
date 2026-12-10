# Conventions from Phase 1 (read before any later phase)

These are the names that actually exist in the code. Where a later plan disagrees, this file wins.

## Server (`web/src`)

| Need | Use |
|---|---|
| Route handler | `export const POST = route<{ id: string }>(async (req, { id }) => …)` from `@/lib/http` |
| Read JSON body | `parseBody(req, schema)` |
| Check login | `requireUser(req, { roles?, allowIncomplete? })` from `@/server/auth/guard` → `AuthUser` |
| Admin only (in a service) | `requireAdmin(actor)` from `@/server/auth/require` |
| Errors | `new AppError(code, message, details?)` from `@/lib/errors`; add new codes there |
| Unique-key clash | `isPrismaError(e, "P2002")` from `@/lib/prisma-errors` |
| Two requests must take turns | Lock rows with `SELECT … FOR UPDATE` inside `db.$transaction`, or compare-and-swap with `updateMany`. Do **not** use `Serializable`: with the pg adapter its conflicts surface as 500s |
| Audit | `audit({ actorId, action, target })` from `@/server/audit` |
| Database | `db` from `@/lib/db`; client generated to `@/generated/prisma/client` |
| Layout | `server/<module>/{service,repo}.ts`; services take `actor: AuthUser` first |

Another site's record is always `NOT_FOUND`, never `FORBIDDEN`.

## Shared (`@shop/shared`)

Zod schemas and API types live in `shared/src/` and are exported from `index.ts`. `createApiClient`, `ApiError`, `normalizePhone`, `Role`, `PublicUser`, `Me`.

## Web screens

Plain Tailwind with the classes `input`, `btn`, `btn-light`, `card`, `error` (no shadcn). `api`, `post(path, body, method)`, `messageOf` from `@/lib/client`; `Field`, `ErrorText`, `formValues` from `@/lib/forms`; `useMe()` inside `app/(portal)/`.

## Mobile (`mobile/`)

`api`, `signIn`, `signOut` from `lib/auth`; `Field`, `Button`, `ErrorText`, `styles` from `lib/ui`. Screens in `app/` (expo-router). Install packages with `npx expo install`.

## Tests (`web/tests`)

Helpers: `resetDb`, `makeOrg` (two sites, admin, manager of A, staff on A and B), `makeUser`, `makeSite`, `actor(user)`, `request(method, path, { token, body, headers })`, `tokenFor(user, password)`, `t0`, `at(seconds)`.

## When you add something

- New table → add it to the `TRUNCATE` list in `resetDb`.
- New env var → `src/lib/env.ts`, `test.env` in `vitest.config.ts`, `.env.example`, `web/.env`, CI.
- New Docker service → `docker-compose.yml` **and** a CI service.
- React is pinned to one version by `overrides` in the root `package.json`; keep it that way.
