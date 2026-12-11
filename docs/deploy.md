# Deploying

## Free trial (running now)

Vercel Hobby is for non-commercial use only.

- Website and API: `https://shop-tasks.vercel.app` (Vercel project `shop-tasks`, root directory `web`, region `bom1`). Deploy from the repo root with `vercel deploy --prod`.
- Database: Supabase project `shop-tasks` (Mumbai). Migrate with `DATABASE_URL=<session pooler, port 5432> npx prisma migrate deploy` in `web/`. The `anon` and `authenticated` roles have no table access; keep it so.
- Scheduler: Supabase `pg_cron` job `shop-tick`, every minute; the secret is `shop_cron_secret` in Vault.
- Files: Cloudflare R2 bucket `shop-tasks-private`; CORS allows GET and PUT from the website only.
- Android APK: in `mobile/`, run `eas init`, then `eas build -p android --profile preview`.

Secrets are in `.env.production` on the developer's computer (not in git).

## Own server

This runs the whole system on one Linux server with Docker.

## Settings: `.env.production`

| Name | What |
|---|---|
| `POSTGRES_PASSWORD` | database password |
| `APP_ORIGIN` | the public HTTPS address, e.g. `https://tasks.example.com` |
| `JWT_SECRET`, `CRON_SECRET`, `QR_SECRET` | each `openssl rand -hex 32` |
| `TOTP_ENC_KEY` | `openssl rand -hex 32` |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY` | file storage login |
| `S3_BUCKET`, `S3_REGION` | e.g. `shop-tasks-private`, `us-east-1` |
| `S3_PUBLIC_ENDPOINT` | HTTPS address of the file storage that phones can reach |
| `S3_ENDPOINT` | set by the compose file; only needed when running without it |
| `DAILY_SUMMARY_AT` | optional, default `23:30` (India time) |
| `INTEGRITY_REQUIRED` | keep `false` until Play Integrity / App Attest is set up |

## Start

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

Create the private bucket once, then the first admin (`npm run seed -w web` with `SEED_ADMIN_*` and `DATABASE_URL` set).

## You must also provide

- An HTTPS proxy in front of port 3000 that **appends** `X-Forwarded-For` (Caddy and nginx do). Login rate limiting depends on it.
- A request timeout of at least 2 minutes (a 500-person import is slow).
- A daily `scripts/backup.sh` from cron, and a restore test now and then.

## Phone app

Push messages need an Expo account: run `eas init` in `mobile/` (adds the project id), add Android FCM credentials, then build with
`EXPO_PUBLIC_API_URL=https://… eas build -p android`. Expo Go cannot receive push messages.

## On AWS later

The image runs on ECS, the database on RDS, files on S3 (change the `S3_*` settings), and the scheduler becomes an EventBridge rule that calls `/api/internal/tick` every minute.
