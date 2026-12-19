# LifePilot Deployment Runbook

## Required secret inventory

Configure the following outside source control:

- `DATABASE_URL` — pooled PostgreSQL URL
- `DIRECT_URL` — direct PostgreSQL URL
- `TEST_DATABASE_URL` and `TEST_DIRECT_URL` — dedicated integration-test database
- `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_AUDIENCE`
- `SUPABASE_STORAGE_BUCKET` and private-storage credentials
- `STORAGE_SIGNING_SECRET`
- `OPENAI_API_KEY` and `OPENAI_MODEL` if AI is enabled
- `CORS_ORIGIN`
- Expo/EAS signing credentials and notification credentials

## API deployment

1. Run migrations with `npm run db:deploy -w @lifepilot/api`.
2. Start the API with `npm run start -w @lifepilot/api`.
3. Start the worker with `npm run start:worker -w @lifepilot/api`.
4. Confirm `/health` and `/ready`.

A production deployment must use a persistent PostgreSQL database, HTTPS, a separate worker process, and private Supabase storage.

## Backup and restore

1. Enable automated PostgreSQL backups and verify the retention period.
2. Record restore procedure and last successful restore test.
3. Before migration, export or snapshot the database.
4. Test restore into a disposable branch/database.
5. Verify migration completion and core login/task/expense flows.

## Security release gate

- No critical/high security findings
- API ownership and authorization tested
- Secrets absent from Git and logs
- Token, note, finance, and AI prompt telemetry redaction verified
- Private vault URLs expire and malware scan state is enforced
- Account deletion and 30-day purge procedure tested
- Staging and production secrets are separate

## Android release

1. Set a unique package ID and production app name.
2. Create an EAS development build for native notifications, storage, and voice modules.
3. Configure Play App Signing.
4. Build and upload the signed AAB.
5. Prepare privacy, terms, deletion URL, support contact, screenshots, and Data Safety declarations.
