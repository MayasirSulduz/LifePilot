import { defineConfig } from 'vitest/config';

const testDatabaseUrl = process.env.TEST_DATABASE_URL
  ?? 'postgresql://postgres@127.0.0.1:54329/lifepilot_test?schema=public';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    setupFiles: ['./src/tests/setup.ts'],
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrl,
      DIRECT_URL: process.env.TEST_DIRECT_URL ?? testDatabaseUrl,
      AUTH_MODE: 'dev',
      STORAGE_DRIVER: 'local',
      STORAGE_DIR: '/tmp/opencode/lifepilot-test-storage',
      STORAGE_SIGNING_SECRET: 'test-signing-secret',
      SIGNED_URL_TTL_SECONDS: '60',
      AI_DEV_FALLBACK: 'true',
      AI_DAILY_REQUEST_LIMIT: '30',
      AI_MONTHLY_TOKEN_LIMIT: '100000',
      PUBLIC_API_URL: '',
      CORS_ORIGIN: '*',
    },
  },
});
