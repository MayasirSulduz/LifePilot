import { randomUUID } from 'node:crypto';
import express, { type NextFunction, type Request, type Response, Router } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { requireAuth } from './lib/auth';
import { idempotencyMiddleware } from './lib/idempotency';
import { errorHandler, notFoundHandler } from './middleware/error';

import { publicAuthRouter, authRouter } from './modules/auth';
import { contentPublicRouter, contentProtectedRouter } from './modules/content';
import { vaultContentRouter, vaultRouter } from './modules/vault';
import { tasksRouter } from './modules/tasks';
import { financeRouter } from './modules/finance';
import { habitsRouter } from './modules/habits';
import { goalsRouter } from './modules/goals';
import { learningRouter } from './modules/learning';
import { notesRouter } from './modules/notes';
import { achievementsRouter } from './modules/achievements';
import { dashboardRouter } from './modules/dashboard';
import { aiRouter } from './modules/ai';
import { remindersRouter, notificationsRouter } from './modules/reminders';
import { accountRouter, exportDownloadRouter } from './modules/account';
import { togetherRouter } from './modules/together';
import { voiceRouter } from './modules/voice';

function requestContext(req: Request, res: Response, next: NextFunction) {
  const incoming = req.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && /^[a-zA-Z0-9._-]{8,80}$/.test(incoming) ? incoming : randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.nodeEnv === 'production') app.set('trust proxy', 1);
  app.use(requestContext);
  app.use(
    helmet({
      crossOriginResourcePolicy: false,
      contentSecurityPolicy: false,
    }),
  );
  const allowedOrigins = env.corsOrigin === '*' ? null : env.corsOrigin.split(',').map((o) => o.trim()).filter(Boolean);
  const isDevOrigin = (origin: string) => /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d+)?$/.test(origin);
  app.use(
    cors({
      origin: allowedOrigins === null
        ? true
        : (origin, callback) => {
            // Native apps send no Origin header; allow them and dev tunnel/LAN origins outside production.
            if (!origin || allowedOrigins.includes(origin) || (env.nodeEnv !== 'production' && isDevOrigin(origin))) {
              callback(null, true);
              return;
            }
            callback(null, false);
          },
      credentials: false,
      exposedHeaders: ['X-Request-Id', 'Idempotent-Replayed', 'RateLimit-Limit', 'RateLimit-Remaining'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'lifepilot-api', version: '1.0.0', time: new Date().toISOString() });
  });
  app.get('/ready', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ready', database: 'ok' });
    } catch {
      res.status(503).json({ status: 'not_ready', database: 'unavailable' });
    }
  });

  if (env.nodeEnv !== 'test') {
    const globalLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 2000,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again shortly.' } },
    });
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 80,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts. Please try again shortly.' } },
    });
    app.use('/v1', globalLimiter);
    app.use('/v1/auth/dev-login', authLimiter);
  }

  // Public, token- or content-based endpoints
  app.use('/v1', publicAuthRouter);
  app.use('/v1', contentPublicRouter);
  app.use('/v1', vaultContentRouter);
  app.use('/v1', exportDownloadRouter);

  // All authenticated endpoints
  const protectedApi = Router();
  protectedApi.use(requireAuth);
  protectedApi.use(idempotencyMiddleware);
  protectedApi.use(authRouter);
  protectedApi.use(contentProtectedRouter);
  protectedApi.use(vaultRouter);
  protectedApi.use(tasksRouter);
  protectedApi.use(financeRouter);
  protectedApi.use(habitsRouter);
  protectedApi.use(goalsRouter);
  protectedApi.use(learningRouter);
  protectedApi.use(notesRouter);
  protectedApi.use(achievementsRouter);
  protectedApi.use(dashboardRouter);
  protectedApi.use(aiRouter);
  protectedApi.use(remindersRouter);
  protectedApi.use(notificationsRouter);
  protectedApi.use(accountRouter);
  protectedApi.use(togetherRouter);
  protectedApi.use(voiceRouter);
  app.use('/v1', protectedApi);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

export const app = createApp();
export default app;
