import { Router } from 'express';
import { z } from 'zod';
import { exportCreateSchema, exportStatuses } from '@lifepilot/shared';
import { prisma } from '../lib/prisma';
import {
  ApiError,
  asyncHandler,
  badRequest,
  conflict,
  dataResponse,
  errorCodes,
  firstParam,
  notFound,
  pageOptions,
  paginationArgs,
  validate,
} from '../lib/http';
import { requireAuth, requireReauth } from '../lib/auth';
import { createExportDownloadTarget, exportContentType, exportFilename, getObjectBuffer, verifyStorageToken } from '../lib/storage';
import { env } from '../config/env';
import { createClient } from '@supabase/supabase-js';

export const accountRouter = Router();
accountRouter.use(requireAuth);

accountRouter.get(
  '/exports',
  asyncHandler(async (req, res) => {
    const page = pageOptions(req.query as Record<string, unknown>);
    const rows = await prisma.export.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: 'desc' },
      ...paginationArgs(page),
    });
    const hasMore = rows.length > page.limit;
    const now = new Date();
    const data = await Promise.all(
      (hasMore ? rows.slice(0, page.limit) : rows).map(async (ex) => {
        if (ex.status === 'ready' && ex.expiresAt && ex.expiresAt < now) {
          const expired = await prisma.export.update({ where: { id: ex.id }, data: { status: 'expired', version: { increment: 1 } } });
          return { ...expired, downloadUrl: null };
        }
        return { ...ex, downloadUrl: null };
      }),
    );
    return res.json({ data: data.map((e) => ({ ...e, createdAt: e.createdAt.toISOString(), updatedAt: e.updatedAt.toISOString() })), nextCursor: hasMore ? data[data.length - 1]?.id ?? null : null });
  }),
);

accountRouter.post(
  '/exports',
  requireReauth,
  asyncHandler(async (req, res) => {
    const body = validate(exportCreateSchema, req.body ?? {});
    const userId = req.user!.userId;
    const pending = await prisma.export.count({ where: { userId, status: { in: ['queued', 'processing'] } } });
    if (pending >= 3) throw conflict(errorCodes.CONFLICT, 'You already have exports in progress. Please wait for them to finish.');
    const created = await prisma.$transaction(async (tx) => {
      const ex = await tx.export.create({
        data: { userId, type: body.type, filters: body.filters ? (body.filters as object) : undefined, status: 'queued' },
      });
      await tx.job.create({
        data: { type: 'process_export', dedupeKey: `export:${ex.id}`, payload: { exportId: ex.id } },
      });
      return ex;
    });
    return dataResponse(res, created, 202);
  }),
);

accountRouter.get(
  '/exports/:id',
  requireReauth,
  asyncHandler(async (req, res) => {
    const ex = await prisma.export.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!ex) throw notFound('Export');
    if (ex.status === 'ready' && ex.expiresAt && ex.expiresAt < new Date()) {
      const expired = await prisma.export.update({ where: { id: ex.id }, data: { status: 'expired', version: { increment: 1 } } });
      return dataResponse(res, { ...expired, downloadUrl: null });
    }
    let downloadUrl: string | null = null;
    if (ex.status === 'ready' && ex.objectKey) {
      const target = await createExportDownloadTarget(req, { id: ex.id, userId: ex.userId, objectKey: ex.objectKey });
      downloadUrl = target.url;
    }
    return dataResponse(res, { ...ex, downloadUrl });
  }),
);

accountRouter.delete(
  '/exports/:id',
  asyncHandler(async (req, res) => {
    const ex = await prisma.export.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!ex) throw notFound('Export');
    await prisma.export.delete({ where: { id: ex.id } });
    return res.status(204).send();
  }),
);

// Token-authorized download (short-lived URL).
export const exportDownloadRouter = Router();
exportDownloadRouter.get(
  '/exports/:id/download',
  asyncHandler(async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : undefined;
    const payload = verifyStorageToken(token, 'export');
    if (!payload) throw new ApiError(403, errorCodes.FORBIDDEN, 'Download link is invalid or has expired.');
    const ex = await prisma.export.findFirst({ where: { id: String(req.params.id), userId: payload.userId, status: 'ready' } });
    if (!ex || !ex.objectKey || ex.objectKey !== payload.key) throw notFound('Export');
    if (!ex.expiresAt || ex.expiresAt < new Date()) {
      throw new ApiError(410, errorCodes.NOT_FOUND, 'This export has expired. Request a new export from Settings.');
    }
    const buffer = await getObjectBuffer(ex.objectKey);
    res.setHeader('Content-Type', exportContentType(ex.type));
    res.setHeader('Content-Disposition', `attachment; filename="${exportFilename(ex.type)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(buffer);
  }),
);

// ───────────────────────────── Delete account ─────────────────────────────

const deleteAccountSchema = z.object({
  confirmation: z.string().max(40).optional(),
  reason: z.string().max(500).optional(),
});

accountRouter.delete(
  '/account',
  requireReauth,
  asyncHandler(async (req, res) => {
    validate(deleteAccountSchema, req.body ?? {});
    const userId = req.user!.userId;
    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
    if (profile.accountStatus !== 'active') return res.status(204).send();

    await prisma.$transaction(async (tx) => {
      await tx.profile.update({
        where: { userId },
        data: { accountStatus: 'pending_deletion', deletionRequestedAt: new Date(), version: { increment: 1 } },
      });
      await tx.pushToken.deleteMany({ where: { userId } });
      await tx.reminder.updateMany({ where: { userId, deletedAt: null }, data: { enabled: false, version: { increment: 1 } } });
      await tx.sharedReminder.updateMany({ where: { createdBy: userId }, data: { cancelledAt: new Date() } });
      await tx.spaceMember.updateMany({ where: { userId, status: 'active' }, data: { status: 'left', leftAt: new Date() } });
      await tx.friendship.updateMany({
        where: { status: 'active', OR: [{ userLowId: userId }, { userHighId: userId }] },
        data: { status: 'ended', endedAt: new Date(), version: { increment: 1 } },
      });
      await tx.friendRequest.updateMany({
        where: { status: 'pending', OR: [{ senderId: userId }, { recipientId: userId }] },
        data: { status: 'cancelled', respondedAt: new Date(), version: { increment: 1 } },
      });
      await tx.sharedHabitLog.deleteMany({ where: { userId } });
      await tx.sharedHabitMember.updateMany({ where: { userId }, data: { optedOutAt: new Date() } });
      await tx.sharedTask.updateMany({ where: { assigneeId: userId }, data: { assigneeId: null, assignmentStatus: 'none', version: { increment: 1 } } });
      await tx.referralCode.deleteMany({ where: { userId } });
      await tx.referral.updateMany({ where: { inviteeId: userId, status: 'pending' }, data: { status: 'rejected', version: { increment: 1 } } });
      await tx.job.upsert({
        where: { dedupeKey: `purge_account:${userId}` },
        create: { type: 'purge_account', dedupeKey: `purge_account:${userId}`, payload: { userId }, runAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) },
        update: {},
      });
    });

    if (env.authMode === 'supabase' && env.supabaseUrl && env.supabaseServiceRoleKey) {
      try {
        const admin = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
        await (admin.auth.admin as unknown as { updateUserById?: (id: string, attrs: Record<string, unknown>) => Promise<unknown> }).updateUserById?.(userId, { ban_duration: '876000h' });
      } catch {
        // Access is already blocked by the API. The purge worker deletes the auth user after 30 days.
      }
    }
    return res.status(204).send();
  }),
);

export { badRequest, exportStatuses, firstParam };
