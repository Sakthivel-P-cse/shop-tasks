# Shop Tasks

Task management for shops, godowns and delivery.

- [Design](docs/superpowers/specs/2026-12-10-shop-tasks-design.md)
- [Build plans](docs/superpowers/plans/)

## Run locally

From the repository root, copy the environment example if you have no `web/.env` yet. For an existing setup, add the scheduler and S3 settings from the example.

```sh
cp -n .env.example web/.env
docker compose --env-file web/.env up -d --wait --build postgres minio
docker compose --env-file web/.env run --rm minio-init
npm ci
npm run db:generate -w web
npm exec -w web -- prisma migrate deploy
npm run seed -w web
npm run dev -w web
```

The portal runs at `http://localhost:3000`. Run `npm run tick -w web` to generate today's runs. `npm test` uses the local PostgreSQL test database and private MinIO bucket.

For Expo on a phone, set `EXPO_PUBLIC_API_URL` to the web server's LAN URL and set `S3_PUBLIC_ENDPOINT` in `web/.env` to the machine's LAN URL on port 9000. Run Compose with `MINIO_PUBLISH_ADDRESS=0.0.0.0` so the phone can reach the signed URLs.
