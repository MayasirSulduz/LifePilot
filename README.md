# LifePilot

LifePilot is an Android-first personal life-management platform with a React Native/Expo client, Express/Prisma API, PostgreSQL database, Supabase authentication/storage integrations, Together shared spaces, and assisted voice workflows.

## Repository layout

- `apps/mobile` — Expo Router mobile and web app
- `apps/api` — Express, Prisma, workers, and integration tests
- `packages/shared` — shared Zod schemas, constants, theme tokens, and helpers
- `docs` — project runbooks and API documentation

## Local development

1. Install Node.js 20.19+ and npm.
2. Configure `apps/api/.env`.
3. Start PostgreSQL or configure Neon URLs.
4. Install dependencies and generate Prisma Client:

```bash
npm install
npm run db:generate -w @lifepilot/api
npm run db:deploy -w @lifepilot/api
npm run db:seed -w @lifepilot/api
```

5. Start the API and mobile app:

```bash
npm run dev:api
npm run dev:mobile
```

The API runs at `http://localhost:4000`; the web app normally runs at `http://localhost:8081`.

## Testing

```bash
npm run typecheck
npm test
npm run build
```

API integration tests require PostgreSQL. Set `TEST_DATABASE_URL` and `TEST_DIRECT_URL` to a dedicated test database before running `npm test -w @lifepilot/api`.

## Environment

Use `.env.example` as the secret inventory. Never commit database passwords, service-role keys, OAuth secrets, or AI keys.

## Documentation

- `docs/openapi.yaml` — implemented API overview
- `docs/deployment.md` — hosting and backup checklist
