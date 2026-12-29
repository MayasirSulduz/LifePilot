# LifePilot

LifePilot is an Android-first personal life-management platform with a React Native/Expo client, Express/Prisma API, PostgreSQL database, Supabase authentication/storage integrations, Together shared spaces, and assisted voice workflows.

## Repository layout

- `apps/mobile` — Expo Router mobile and web app
- `apps/api` — Express, Prisma, background worker, and integration tests
- `packages/shared` — shared Zod schemas, constants, theme tokens, and helpers
- `docs` — project runbooks and API documentation

---

## Prerequisites

- **Node.js 20.19+** and npm
- **PostgreSQL** (local) or a **Neon** database
- **Supabase** project (only needed for real authentication/storage)
- For Android testing: **Expo Go** app or an Android emulator

Check your versions:

```bash
node -v
npm -v
```

---

## 1. Install dependencies

Run from the repository root:

```bash
npm install
```

## 2. Configure environment variables

### API — `apps/api/.env`

Create `apps/api/.env` (use `.env.example` as a reference):

```bash
cp .env.example apps/api/.env
```

Key variables:

| Variable | Purpose | Example |
|----------|---------|---------|
| `DATABASE_URL` | Pooled PostgreSQL/Neon connection string | `postgresql://user:pass@host/db?sslmode=require` |
| `DIRECT_URL` | Direct (non-pooled) database URL for migrations | `postgresql://user:pass@host/db?sslmode=require` |
| `PORT` | API port | `4000` |
| `API_BASE_PATH` | API route prefix | `/v1` |
| `AUTH_MODE` | `dev` (bypass Supabase) or `supabase` (production) | `dev` |
| `SUPABASE_URL` | Supabase project URL (for `AUTH_MODE=supabase`) | `https://xxx.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (server only) | `eyJ...` |
| `SUPABASE_JWKS_URL` | JWKS endpoint for token verification | `https://xxx.supabase.co/auth/v1/.well-known/jwks.json` |
| `STORAGE_DRIVER` | `local` (writes to `apps/api/storage`) or `supabase` | `local` |
| `CORS_ORIGIN` | Allowed web origin | `http://localhost:8081` |
| `WORKER_POLL_MS` | Worker poll interval (ms) | `2000` |

> **Local testing tip:** Set `AUTH_MODE=dev` to bypass Supabase and create test accounts quickly. Use `AUTH_MODE=supabase` for real Google/email login.

### Mobile — `apps/mobile/.env`

Create `apps/mobile/.env`:

```bash
cat > apps/mobile/.env <<'EOF'
EXPO_PUBLIC_API_URL=http://localhost:4000
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
EXPO_PUBLIC_OAUTH_REDIRECT_URL=lifepilot://auth/callback
EOF
```

| Variable | Purpose |
|----------|---------|
| `EXPO_PUBLIC_API_URL` | Base URL of the API (use your machine's LAN IP on a physical device, e.g. `http://192.168.1.10:4000`) |
| `EXPO_PUBLIC_SUPABASE_URL` | Supabase project URL (leave empty to use dev login) |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/public key |
| `EXPO_PUBLIC_OAUTH_REDIRECT_URL` | Redirect URL used after Google OAuth |

> If both `EXPO_PUBLIC_SUPABASE_*` values are empty, the app falls back to dev login mode.

## 3. Set up the database

From the repository root:

```bash
npm run db:generate -w @lifepilot/api
npm run db:deploy -w @lifepilot/api
npm run db:seed -w @lifepilot/api
```

- `db:generate` — generates the Prisma Client
- `db:deploy` — applies migrations (`prisma migrate deploy`)
- `db:seed` — seeds sample data
- Use `npm run db:migrate` instead of `db:deploy` when actively developing new migrations

---

## 4. Start the application

Open **separate terminals** in the repository root.

### Terminal 1 — API server

```bash
npm run dev:api
```

- Runs the Express API with hot reload on `http://localhost:4000`
- Health check: `http://localhost:4000/health` (or `/v1/health` depending on config)

### Terminal 2 — Mobile / Web app

```bash
npm run dev:mobile
```

- Starts the Expo dev server
- Web app: `http://localhost:8081`
- Scan the QR code with **Expo Go** to run on Android

Or launch a specific platform from `apps/mobile`:

```bash
npm run android -w @lifepilot/mobile   # Android emulator / device
npm run web -w @lifepilot/mobile       # Web browser
npm run ios -w @lifepilot/mobile       # iOS simulator (macOS only)
```

### Terminal 3 — Background worker (reminders, push notifications, exports)

```bash
npm run dev:worker
```

> The worker processes due reminders, sends Expo push notifications, exports, and account purges. Without it, scheduled background jobs will not run.

---

## Quick start (TL;DR)

```bash
# 1. Install
npm install

# 2. Configure apps/api/.env and apps/mobile/.env (see above)

# 3. Prepare database
npm run db:generate -w @lifepilot/api
npm run db:deploy -w @lifepilot/api
npm run db:seed -w @lifepilot/api

# 4. Start each in its own terminal
npm run dev:api      # http://localhost:4000
npm run dev:mobile   # http://localhost:8081 (web) + Expo Go QR
npm run dev:worker   # background jobs
```

---

## Using the app

1. Open `http://localhost:8081` (web) or scan the Expo QR code (Android).
2. **Sign in** with Google/email (requires `AUTH_MODE=supabase` and valid Supabase config) or use dev login (`AUTH_MODE=dev`).
3. Complete **onboarding** (name, timezone, focus areas).
4. You land on the **dashboard (`/home`)**, which links to:
   - Tasks & reminders
   - Habits & streaks
   - Finance / money tracking
   - Goals
   - Notes & Vault (secure documents)
   - Learning & Achievements
   - Together (shared spaces)
   - Voice assistant & AI helper
5. **Settings** lets you manage theme, notifications, quiet hours, voice, biometric lock, and data.

### Push notifications

Push notifications require the worker (`npm run dev:worker`) and are supported on native Android/iOS (not web).

---

## Testing & quality checks

Run from the repository root:

```bash
npm run typecheck   # TypeScript checks for shared, api, mobile
npm test            # Unit + integration tests
npm run build       # Build shared package and API
```

API integration tests require a dedicated PostgreSQL test database. Set these in `apps/api/.env`:

```bash
TEST_DATABASE_URL="postgresql://user:pass@host/testdb"
TEST_DIRECT_URL="postgresql://user:pass@host/testdb"
```

Then run just the API tests:

```bash
npm test -w @lifepilot/api
```

Lint the mobile app:

```bash
npm run lint -w @lifepilot/mobile
```

---

## Building for production

```bash
npm run build
```

- Builds `packages/shared` and the API into `apps/api/dist`
- Run the compiled server with `npm run start -w @lifepilot/api`
- Run the compiled worker with `npm run start:worker -w @lifepilot/api`
- Build the web bundle with `npm run build:web -w @lifepilot/mobile`

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `This account is no longer active` | Profile `accountStatus` is `deleted`/`pending_deletion`. Set it back to `active` in the DB. |
| `Endpoint not found` on `/v1/auth/dev-login` | API is not in `AUTH_MODE=dev`, or it was not restarted after changing `.env`. |
| `localhost:8081 refused to connect` | Expo dev server is not running — start `npm run dev:mobile`. |
| `Can't reach database server` | Check `DATABASE_URL`/`DIRECT_URL` and network access to PostgreSQL/Neon. |
| Google login doesn't redirect to dashboard | Ensure the OAuth callback handler routes `oauth` flow to `/home` (`apps/mobile/src/app/_layout.tsx`). |
| Push notifications not arriving | Worker must be running (`npm run dev:worker`) and notifications allowed on device; web is unsupported. |

---

## Environment safety

Use `.env.example` as the secret inventory. Never commit database passwords, service-role keys, OAuth secrets, or AI keys. `.env` files are git-ignored.

---

## Documentation

- `docs/openapi.yaml` — implemented API overview
- `docs/deployment.md` — hosting and backup checklist
- `docs/maestro.md` — UI test flows
