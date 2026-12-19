import 'dotenv/config';
import { app } from './app';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { ensureStaticContent } from './services/staticContent';

async function main() {
  await ensureStaticContent().catch((error) => console.warn('[startup] static content not seeded yet:', error instanceof Error ? error.message : error));
  const server = app.listen(env.port, () => {
    console.log(`[api] LifePilot API listening on http://localhost:${env.port} (${env.nodeEnv}, auth=${env.authMode}, storage=${env.storageDriver})`);
  });
  const shutdown = (signal: string) => {
    console.log(`[api] ${signal} received, shutting down`);
    server.close(() => {
      void prisma.$disconnect().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[api] failed to start', error);
  process.exit(1);
});
