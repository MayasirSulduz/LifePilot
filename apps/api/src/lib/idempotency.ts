import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { errorCodes } from '@lifepilot/shared';
import { prisma } from './prisma';
import { conflict } from './http';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SKIP_PREFIXES = ['/v1/auth/dev-login', '/v1/auth/session'];

function hashRequest(req: Request): string {
  let body: unknown = req.body;
  if (Buffer.isBuffer(body)) body = body.toString('base64');
  const hash = createHash('sha256');
  hash.update(req.method);
  hash.update(req.originalUrl);
  try {
    hash.update(JSON.stringify(body ?? null));
  } catch {
    hash.update(String(body));
  }
  return hash.digest('hex');
}

export async function idempotencyMiddleware(req: Request, res: Response, next: NextFunction) {
  try {
    if (!MUTATING.has(req.method) || !req.user) return next();
    if (SKIP_PREFIXES.some((prefix) => req.path.startsWith(prefix))) return next();
    if (req.path.includes('/content') || req.path.includes('/download')) return next();
    const key = req.headers['idempotency-key'];
    if (typeof key !== 'string' || key.length < 8 || key.length > 120) return next();

    const requestHash = hashRequest(req);
    const existing = await prisma.mutationKey.findUnique({
      where: { userId_key: { userId: req.user.userId, key } },
    });

    if (existing) {
      if (existing.expiresAt.getTime() > Date.now()) {
        if (existing.requestHash !== requestHash) {
          throw conflict(errorCodes.IDEMPOTENCY_MISMATCH, 'This idempotency key was already used with a different request.');
        }
        res.setHeader('Idempotent-Replayed', 'true');
        return res.status(existing.statusCode).json(existing.responseBody);
      }
      await prisma.mutationKey.delete({ where: { id: existing.id } }).catch(() => undefined);
    }

    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      const status = res.statusCode;
      if (req.user && status >= 200 && status < 300 && body && typeof body === 'object' && !res.headersSent) {
        const resourceId =
          typeof (body as { data?: { id?: unknown } }).data?.id === 'string'
            ? ((body as { data: { id: string } }).data.id)
            : undefined;
        void prisma.mutationKey
          .create({
            data: {
              userId: req.user.userId,
              key,
              requestHash,
              method: req.method,
              path: req.originalUrl,
              statusCode: status,
              responseBody: body as object,
              resourceId,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          })
          .catch(() => undefined);
      }
      return originalJson(body);
    }) as Response['json'];

    return next();
  } catch (error) {
    return next(error);
  }
}
