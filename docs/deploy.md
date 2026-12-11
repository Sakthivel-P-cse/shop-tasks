# Deploying

Nothing is deployed yet. This runs the whole system on one Linux server with Docker.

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
