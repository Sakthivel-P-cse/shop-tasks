# Shop Tasks

Task management for shops, godowns and delivery.

- [Design](docs/superpowers/specs/2026-12-10-shop-tasks-design.md)
- [Build plans](docs/superpowers/plans/)
- [Deploying](docs/deploy.md)
- [Connecting other software](docs/api.md)

## Run locally

```bash
cp .env.example web/.env          # then replace every "change-me" value
npm install && npm run db:generate -w web
docker compose up -d --build      # Postgres and file storage (first build is slow)
docker compose run --rm minio-init
(cd web && npx prisma migrate deploy)
npm run seed -w web               # first admin, from SEED_ADMIN_* in web/.env
npm run dev -w web                # http://localhost:3000
npm run tick -w web               # runs the scheduler once (run every minute in production)
```

Phone app: `cd mobile && EXPO_PUBLIC_API_URL=http://<computer-ip>:3000 npx expo start`.
For file uploads from a phone, set `S3_PUBLIC_ENDPOINT` to the computer's address too.

Tests: `npm test`.

## Needs setup before real use

- Push messages: Expo account and Android FCM credentials (see `docs/deploy.md`).
- Delivery codes by SMS: no provider is connected, so customers receive nothing.
- Genuine-app check (Play Integrity / App Attest): switched off.
- Billing: CSV upload works; a connector for a specific billing product is not built.
- Automatic tasks (stock received, bill to delivery) need a rule per site on the Automation page.
