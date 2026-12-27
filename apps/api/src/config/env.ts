import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Always load apps/api/.env regardless of the directory the process was started from.
const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(apiRoot, '.env') });

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes'].includes(raw.toLowerCase());
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: int('PORT', 4000),
  databaseUrl: process.env.DATABASE_URL ?? '',
  authMode: (process.env.AUTH_MODE ?? 'dev') as 'dev' | 'supabase',
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  supabaseJwksUrl: process.env.SUPABASE_JWKS_URL ?? '',
  supabaseJwtAudience: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated',
  storageDriver: (process.env.STORAGE_DRIVER ?? 'local') as 'local' | 'supabase',
  storageBucket: process.env.SUPABASE_STORAGE_BUCKET ?? 'lifepilot-vault',
  storageDir: process.env.STORAGE_DIR ?? '',
  storageSigningSecret: process.env.STORAGE_SIGNING_SECRET ?? 'local-dev-secret-change-me',
  signedUrlTtlSeconds: int('SIGNED_URL_TTL_SECONDS', 60),
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  freellmApiKey: process.env.FREELLM_API_KEY ?? '',
  freellmBaseUrl: process.env.FREELLM_BASE_URL ?? 'http://localhost:3001/v1',
  openaiModel: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
  aiDailyRequestLimit: int('AI_DAILY_REQUEST_LIMIT', 30),
  aiMonthlyTokenLimit: int('AI_MONTHLY_TOKEN_LIMIT', 100_000),
  aiRetentionDays: int('AI_RETENTION_DAYS', 30),
  aiDevFallback: bool('AI_DEV_FALLBACK', true),
  workerPollMs: int('WORKER_POLL_MS', 2000),
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  reauthFreshSeconds: int('REAUTH_FRESH_SECONDS', 300),
  publicApiUrl: process.env.PUBLIC_API_URL ?? '',
};

export function isProduction(): boolean {
  return env.nodeEnv === 'production';
}
