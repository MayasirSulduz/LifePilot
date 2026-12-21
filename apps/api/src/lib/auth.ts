import { randomBytes, randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { errorCodes } from '@lifepilot/shared';
import { env } from '../config/env';
import { prisma } from './prisma';
import { ApiError, asyncHandler, forbidden, unauthorized } from './http';

export interface AuthUser {
  userId: string;
  email?: string;
  name?: string;
  iat?: number;
  token?: string;
  sessionId?: string;
  isDev: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!jwks) {
    const url = env.supabaseJwksUrl || `${env.supabaseUrl.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`;
    jwks = createRemoteJWKSet(new URL(url));
  }
  return jwks;
}

export async function verifyAccessToken(token: string): Promise<AuthUser> {
  if (env.authMode === 'dev') {
    if (!token.startsWith('dev:')) throw unauthorized('Invalid development token.');
    const userId = token.slice(4);
    if (!UUID_RE.test(userId)) throw unauthorized('Invalid development user id.');
    return { userId, isDev: true, token, sessionId: `dev-${userId}` };
  }

  try {
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer: `${env.supabaseUrl.replace(/\/$/, '')}/auth/v1`,
      audience: env.supabaseJwtAudience,
    });
    if (!payload.sub) throw unauthorized('Token has no subject.');
    const metadata = payload.user_metadata as { full_name?: string; name?: string } | undefined;
    return {
      userId: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      name: metadata?.full_name ?? metadata?.name,
      iat: typeof payload.iat === 'number' ? payload.iat : undefined,
      token,
      sessionId: typeof payload.session_id === 'string' ? payload.session_id : undefined,
      isDev: false,
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (env.nodeEnv !== 'production') {
      const reason = error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown verification error';
      console.warn(`[auth] Supabase access token verification failed: ${reason}`);
    }
    throw unauthorized('The session is invalid or has expired.');
  }
}

export const defaultExpenseCategories = [
  'Food & Dining',
  'Groceries',
  'Transport',
  'Rent',
  'Utilities',
  'Shopping',
  'Health',
  'Entertainment',
  'Education',
  'Other',
];

export const defaultIncomeCategories = ['Salary', 'Freelance', 'Business', 'Gifts', 'Other Income'];

function normalize(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

async function createUniqueReferralCode(userId: string): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = `LP${randomBytes(3).toString('hex').toUpperCase()}`;
    const existing = await prisma.referralCode.findUnique({ where: { code } });
    if (!existing) {
      try {
        await prisma.referralCode.create({ data: { userId, code } });
        return code;
      } catch {
        // collision or concurrent creation — retry lookup below
      }
    }
  }
  const existing = await prisma.referralCode.findUnique({ where: { userId } });
  return existing?.code ?? `LP${userId.slice(0, 6).toUpperCase()}`;
}

export async function provisionUser(user: { userId: string; name?: string | null; email?: string | null }) {
  const existing = await prisma.profile.findUnique({ where: { userId: user.userId } });
  if (existing) return existing;

  const displayName = (user.name?.trim() || user.email?.split('@')[0] || 'Pilot').slice(0, 80);
  try {
    const profile = await prisma.$transaction(async (tx) => {
      const created = await tx.profile.create({
        data: { userId: user.userId, displayName },
      });
      await tx.preference.create({ data: { userId: user.userId } });
      await tx.aiPreference.create({ data: { userId: user.userId } });
      const categories = [
        ...defaultExpenseCategories.map((name) => ({ userId: user.userId, name, normalizedName: normalize(name), type: 'expense' })),
        ...defaultIncomeCategories.map((name) => ({ userId: user.userId, name, normalizedName: normalize(name), type: 'income' })),
      ];
      await tx.category.createMany({ data: categories, skipDuplicates: true });
      return created;
    });
    await createUniqueReferralCode(user.userId);
    return profile;
  } catch {
    const raced = await prisma.profile.findUnique({ where: { userId: user.userId } });
    if (raced) return raced;
    throw new Error('Unable to provision user profile');
  }
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const requireAuth = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  const token = header.slice('Bearer '.length).trim();
  const user = await verifyAccessToken(token);
  const profile = await provisionUser({ userId: user.userId, name: user.name, email: user.email });
  if (profile.accountStatus === 'pending_deletion' || profile.accountStatus === 'deleted') {
    throw new ApiError(401, errorCodes.UNAUTHENTICATED, 'This account is no longer active.');
  }
  req.user = user;
  next();
});

export function requireReauth(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.isDev) {
    if (req.headers['x-reauth'] !== 'true') {
      return next(new ApiError(403, errorCodes.REAUTH_REQUIRED, 'Please confirm your identity to continue.'));
    }
    return next();
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  const issuedAt = req.user?.iat ?? 0;
  if (!issuedAt || nowSeconds - issuedAt > env.reauthFreshSeconds) {
    return next(new ApiError(403, errorCodes.REAUTH_REQUIRED, 'Please sign in again to continue.'));
  }
  return next();
}

export function isBlockedEitherWay(a: string, b: string) {
  return prisma.block.findFirst({
    where: {
      OR: [
        { blockerId: a, blockedId: b },
        { blockerId: b, blockedId: a },
      ],
    },
  });
}

export function newUuid(): string {
  return randomUUID();
}

export { forbidden };
