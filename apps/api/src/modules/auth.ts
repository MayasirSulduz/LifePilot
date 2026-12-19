import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { errorCodes, profileUpdateSchema, preferencesUpdateSchema } from '@lifepilot/shared';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import {
  ApiError,
  asyncHandler,
  assertVersion,
  badRequest,
  conflict,
  dataResponse,
  forbidden,
  notFound,
  serialize,
  validate,
} from '../lib/http';
import { provisionUser, requireAuth } from '../lib/auth';
import { ensureStaticContent, currentLegalVersions } from '../services/staticContent';

const devLoginSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().email().optional(),
});

const legalAcceptanceSchema = z.object({
  documentKey: z.enum(['terms', 'privacy']),
  version: z.string().min(1).max(20),
});

const pushTokenSchema = z.object({
  token: z.string().min(8).max(300),
  deviceId: z.string().min(1).max(120),
  platform: z.enum(['android', 'ios', 'web']).default('android'),
});

const onboardingSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  timezone: z.string().min(1).max(60).default('Asia/Kolkata'),
  currency: z.literal('INR').default('INR'),
  focusAreas: z.array(z.string().max(40)).max(10).optional(),
});

function supabaseAdmin() {
  if (!env.supabaseUrl || !env.supabaseServiceRoleKey) return null;
  return createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const publicAuthRouter = Router();

publicAuthRouter.post(
  '/auth/dev-login',
  asyncHandler(async (req, res) => {
    if (env.authMode !== 'dev') {
      throw notFound('Endpoint');
    }
    const body = validate(devLoginSchema, req.body ?? {});
    const userId = randomUUID();
    const profile = await provisionUser({ userId, name: body.name, email: body.email });
    await ensureStaticContent();
    return res.json({
      data: serialize({
        token: `dev:${userId}`,
        userId,
        email: body.email ?? null,
        name: profile.displayName,
      }),
    });
  }),
);

// ───────────────────────── Protected endpoints ─────────────────────────

export const authRouter = Router();
authRouter.use(requireAuth);

authRouter.post(
  '/auth/logout',
  asyncHandler(async (req, res) => {
    if (!req.user!.isDev && req.user!.token && supabaseAdmin()) {
      try {
        await supabaseAdmin()!.auth.admin.signOut(req.user!.token, 'local');
      } catch {
        // Client-side sign-out still clears the local session.
      }
    }
    return res.status(204).send();
  }),
);

authRouter.get(
  '/auth/session',
  asyncHandler(async (req, res) => {
    await ensureStaticContent();
    const userId = req.user!.userId;
    const [profile, preference, aiPreference, legalVersions] = await Promise.all([
      prisma.profile.findUniqueOrThrow({ where: { userId } }),
      prisma.preference.findUniqueOrThrow({ where: { userId } }),
      prisma.aiPreference.findUniqueOrThrow({ where: { userId } }),
      currentLegalVersions(),
    ]);
    return res.json({
      data: serialize({
        user: { id: userId, email: req.user!.email ?? null, name: req.user!.name ?? profile.displayName },
        profile,
        preferences: preference,
        aiPreferences: aiPreference,
        legalVersions,
        featureFlags: { together: true, voice: true, ai: true, vault: true },
      }),
    });
  }),
);

authRouter.get(
  '/auth/sessions',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    if (env.authMode === 'dev' || !supabaseAdmin()) {
      return dataResponse(res, [
        {
          id: user.sessionId ?? 'dev-session',
          device: 'Development device',
          platform: 'android',
          current: true,
          lastActiveAt: new Date().toISOString(),
        },
      ]);
    }
    try {
      const admin = supabaseAdmin()!;
      const result = await (admin.auth.admin as unknown as { listUserSessions?: (id: string) => Promise<{ data?: { sessions?: unknown[] } }> }).listUserSessions?.(user.userId);
      const sessions = result?.data?.sessions ?? [];
      return dataResponse(
        res,
        sessions.map((raw) => {
          const s = raw as { id?: string; user_agent?: string; created_at?: string; updated_at?: string };
          return {
            id: s.id,
            device: s.user_agent ?? 'Unknown device',
            platform: /android/i.test(s.user_agent ?? '') ? 'android' : /iphone|ios/i.test(s.user_agent ?? '') ? 'ios' : 'web',
            current: s.id === user.sessionId,
            lastActiveAt: s.updated_at ?? s.created_at,
          };
        }),
      );
    } catch {
      return dataResponse(res, [
        { id: user.sessionId ?? 'current', device: 'Current session', platform: 'android', current: true, lastActiveAt: new Date().toISOString() },
      ]);
    }
  }),
);

authRouter.delete(
  '/auth/sessions/:id',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = String(req.params.id);
    if (env.authMode === 'dev') {
      if (id === (user.sessionId ?? 'dev-session')) {
        throw forbidden('Use logout to end the current session.');
      }
      return res.status(204).send();
    }
    if (id === user.sessionId) throw forbidden('Use logout to end the current session.');
    const response = await fetch(
      `${env.supabaseUrl.replace(/\/$/, '')}/auth/v1/admin/users/${user.userId}/sessions/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: {
          apikey: env.supabaseServiceRoleKey,
          Authorization: `Bearer ${env.supabaseServiceRoleKey}`,
        },
      },
    );
    if (!response.ok && response.status !== 404) {
      throw new ApiError(502, errorCodes.INTERNAL_ERROR, 'Could not revoke that session. Please try again.');
    }
    return res.status(204).send();
  }),
);

authRouter.get(
  '/profile',
  asyncHandler(async (req, res) => {
    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId: req.user!.userId } });
    return dataResponse(res, { ...profile, email: req.user!.email ?? null });
  }),
);

authRouter.patch(
  '/profile',
  asyncHandler(async (req, res) => {
    const body = validate(profileUpdateSchema, req.body);
    const userId = req.user!.userId;
    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
    if (profile.accountStatus !== 'active') throw forbidden('This account is no longer active.');
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.profile.update({
        where: { userId },
        data: {
          ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
          ...(body.avatarKey !== undefined ? { avatarKey: body.avatarKey } : {}),
          ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
          ...(body.currency !== undefined ? { currency: body.currency } : {}),
          version: { increment: 1 },
        },
      });
      if (body.acceptedLegal) {
        for (const doc of body.acceptedLegal) {
          await tx.legalAcceptance.upsert({
            where: { userId_documentKey_version: { userId, documentKey: doc.documentKey, version: doc.version } },
            create: { userId, documentKey: doc.documentKey, version: doc.version },
            update: {},
          });
        }
      }
      return next;
    });
    return dataResponse(res, { ...updated, email: req.user!.email ?? null });
  }),
);

authRouter.post(
  '/onboarding',
  asyncHandler(async (req, res) => {
    const body = validate(onboardingSchema, req.body);
    const userId = req.user!.userId;
    const updated = await prisma.profile.update({
      where: { userId },
      data: {
        displayName: body.displayName,
        timezone: body.timezone,
        currency: body.currency,
        onboardingCompletedAt: new Date(),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

authRouter.get(
  '/preferences',
  asyncHandler(async (req, res) => {
    const preference = await prisma.preference.findUniqueOrThrow({ where: { userId: req.user!.userId } });
    return dataResponse(res, preference);
  }),
);

authRouter.patch(
  '/preferences',
  asyncHandler(async (req, res) => {
    const body = validate(preferencesUpdateSchema, req.body);
    const userId = req.user!.userId;
    const current = await prisma.preference.findUniqueOrThrow({ where: { userId } });
    assertVersion(current.version, body.expectedVersion);
    const updated = await prisma.preference.update({
      where: { userId },
      data: {
        ...(body.theme !== undefined ? { theme: body.theme } : {}),
        ...(body.quietHours !== undefined ? { quietHours: body.quietHours === null ? Prisma.DbNull : body.quietHours } : {}),
        ...(body.notificationPrefs !== undefined ? { notificationPrefs: body.notificationPrefs } : {}),
        ...(body.locale !== undefined ? { locale: body.locale } : {}),
        ...(body.voiceEnabled !== undefined ? { voiceEnabled: body.voiceEnabled } : {}),
        ...(body.readAloud !== undefined ? { readAloud: body.readAloud } : {}),
        ...(body.speechRate !== undefined ? { speechRate: body.speechRate } : {}),
        ...(body.simplifiedMode !== undefined ? { simplifiedMode: body.simplifiedMode } : {}),
        ...(body.textScale !== undefined ? { textScale: body.textScale } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

authRouter.post(
  '/legal/acceptances',
  asyncHandler(async (req, res) => {
    const body = validate(legalAcceptanceSchema, req.body);
    const userId = req.user!.userId;
    const doc = await prisma.legalDocument.findFirst({ where: { documentKey: body.documentKey, version: body.version, active: true } });
    if (!doc) throw badRequest('Unknown legal document version.');
    const acceptance = await prisma.legalAcceptance.upsert({
      where: { userId_documentKey_version: { userId, documentKey: body.documentKey, version: body.version } },
      create: { userId, documentKey: body.documentKey, version: body.version },
      update: {},
    });
    return dataResponse(res, acceptance, 201);
  }),
);

authRouter.post(
  '/push-tokens',
  asyncHandler(async (req, res) => {
    const body = validate(pushTokenSchema, req.body);
    const userId = req.user!.userId;
    const token = await prisma.$transaction(async (tx) => {
      // A device token belongs to one account at a time; signing in on a shared device moves it.
      await tx.pushToken.deleteMany({ where: { token: body.token, userId: { not: userId } } });
      await tx.pushToken.deleteMany({ where: { userId, deviceId: body.deviceId, token: { not: body.token } } });
      return tx.pushToken.upsert({
        where: { userId_deviceId: { userId, deviceId: body.deviceId } },
        create: { userId, token: body.token, deviceId: body.deviceId, platform: body.platform },
        update: { token: body.token, platform: body.platform, enabled: true, lastSeenAt: new Date() },
      });
    });
    return dataResponse(res, token, 201);
  }),
);

authRouter.delete(
  '/push-tokens/:id',
  asyncHandler(async (req, res) => {
    const token = await prisma.pushToken.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!token) throw notFound('Push token');
    await prisma.pushToken.delete({ where: { id: token.id } });
    return res.status(204).send();
  }),
);

authRouter.post(
  '/push-tokens/remove',
  asyncHandler(async (req, res) => {
    const body = validate(z.object({ token: z.string().min(8).max(300) }), req.body);
    await prisma.pushToken.deleteMany({ where: { token: body.token, userId: req.user!.userId } });
    return res.status(204).send();
  }),
);
