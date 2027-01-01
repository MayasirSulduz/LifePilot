import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { reminderCreateSchema, reminderUpdateSchema } from '@lifepilot/shared';
import { prisma } from '../lib/prisma';
import {
  asyncHandler,
  assertVersion,
  badRequest,
  conflict,
  dataResponse,
  dateOnly,
  errorCodes,
  firstParam,
  notFound,
  pageOptions,
  paginated,
  paginationArgs,
  validate,
} from '../lib/http';
import { requireAuth } from '../lib/auth';

export const remindersRouter = Router();
remindersRouter.use(requireAuth);

async function verifyTarget(userId: string, targetType?: string | null, targetId?: string | null) {
  if (!targetType || !targetId) return;
  const checks: Record<string, () => Promise<unknown>> = {
    task: () => prisma.task.findFirst({ where: { id: targetId, userId, deletedAt: null } }),
    goal: () => prisma.goal.findFirst({ where: { id: targetId, userId, deletedAt: null } }),
    habit: () => prisma.habit.findFirst({ where: { id: targetId, userId, deletedAt: null } }),
    document: () => prisma.document.findFirst({ where: { id: targetId, userId, deletedAt: null } }),
    subscription: () => prisma.subscription.findFirst({ where: { id: targetId, userId } }),
  };
  const check = checks[targetType];
  if (!check) throw badRequest('Unsupported reminder target type.', { targetType: ['Unsupported target type'] });
  const found = await check();
  if (!found) throw badRequest('The linked record was not found.', { targetId: ['Linked record not found'] });
}

remindersRouter.get(
  '/reminders',
  asyncHandler(async (req, res) => {
    const page = pageOptions(req.query as Record<string, unknown>);
    const enabled = firstParam(req.query.enabled);
    const targetType = firstParam(req.query.targetType);
    const targetId = firstParam(req.query.targetId);
    const from = firstParam(req.query.from);
    const to = firstParam(req.query.to);
    const rows = await prisma.reminder.findMany({
      where: {
        userId: req.user!.userId,
        deletedAt: null,
        ...(enabled === 'true' ? { enabled: true } : enabled === 'false' ? { enabled: false } : {}),
        ...(targetType ? { targetType } : {}),
        ...(targetId ? { targetId } : {}),
        ...(from || to
          ? {
              scheduledAt: {
                ...(from ? { gte: new Date(from) } : {}),
                ...(to ? { lte: new Date(to) } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ enabled: 'desc' }, { scheduledAt: 'asc' }],
      ...paginationArgs(page),
    });
    return res.json(paginated(rows, page.limit));
  }),
);

remindersRouter.post(
  '/reminders',
  asyncHandler(async (req, res) => {
    const body = validate(reminderCreateSchema, req.body);
    const userId = req.user!.userId;
    await verifyTarget(userId, body.targetType, body.targetId);
    const scheduledAt = new Date(body.scheduledAt);
    if (scheduledAt.getTime() <= Date.now()) {
      throw badRequest('Reminder time must be in the future.', { scheduledAt: ['Must be in the future'] });
    }
    const created = await prisma.reminder.create({
      data: {
        userId,
        title: body.title,
        scheduledAt,
        timezone: body.timezone,
        recurrence: body.recurrence ? (body.recurrence as object) : undefined,
        enabled: body.enabled,
        targetType: body.targetType ?? null,
        targetId: body.targetId ?? null,
      },
    });
    return dataResponse(res, created, 201);
  }),
);

remindersRouter.get(
  '/reminders/:id',
  asyncHandler(async (req, res) => {
    const row = await prisma.reminder.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!row) throw notFound('Reminder');
    return dataResponse(res, row);
  }),
);

remindersRouter.patch(
  '/reminders/:id',
  asyncHandler(async (req, res) => {
    const body = validate(reminderUpdateSchema, req.body);
    const existing = await prisma.reminder.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Reminder');
    assertVersion(existing.version, body.expectedVersion);
    if (body.scheduledAt !== undefined && new Date(body.scheduledAt).getTime() <= Date.now()) {
      throw badRequest('Reminder time must be in the future.', { scheduledAt: ['Must be in the future'] });
    }
    if (body.targetType || body.targetId) await verifyTarget(req.user!.userId, body.targetType ?? existing.targetType, body.targetId ?? existing.targetId);
    const updated = await prisma.reminder.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.scheduledAt !== undefined ? { scheduledAt: new Date(body.scheduledAt) } : {}),
        ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
        ...(body.recurrence !== undefined ? { recurrence: body.recurrence ? (body.recurrence as object) : Prisma.DbNull } : {}),
        ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
        ...(body.targetType !== undefined ? { targetType: body.targetType } : {}),
        ...(body.targetId !== undefined ? { targetId: body.targetId } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

remindersRouter.delete(
  '/reminders/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.reminder.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Reminder');
    await prisma.reminder.update({ where: { id: existing.id }, data: { deletedAt: new Date(), enabled: false, version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Notifications ─────────────────────────────

const notificationPatchSchema = z.object({ read: z.boolean().default(true) });
const notificationUpdateAllSchema = z.object({ read: z.boolean().default(true) });

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const page = pageOptions(req.query as Record<string, unknown>);
    const unread = firstParam(req.query.unread) === 'true';
    const userId = req.user!.userId;
    const where = { userId, ...(unread ? { readAt: null } : {}) };
    const [rows, unreadCount] = await Promise.all([
      prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...paginationArgs(page) }),
      prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    const hasMore = rows.length > page.limit;
    const data = (hasMore ? rows.slice(0, page.limit) : rows).map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() }));
    return res.json({ data, nextCursor: hasMore ? data[data.length - 1]?.id ?? null : null, unreadCount });
  }),
);

notificationsRouter.patch(
  '/notifications/:id',
  asyncHandler(async (req, res) => {
    const body = validate(notificationPatchSchema, req.body ?? {});
    const existing = await prisma.notification.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Notification');
    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: { readAt: body.read ? existing.readAt ?? new Date() : null, version: { increment: 1 } },
    });
    return dataResponse(res, updated);
  }),
);

notificationsRouter.post(
  '/notifications/read-all',
  asyncHandler(async (req, res) => {
    const body = validate(notificationUpdateAllSchema, req.body ?? {});
    const result = await prisma.notification.updateMany({
      where: { userId: req.user!.userId, readAt: body.read ? null : { not: null } },
      data: { readAt: body.read ? new Date() : null, version: { increment: 1 } },
    });
    return dataResponse(res, { updated: result.count });
  }),
);

export { conflict, dateOnly, errorCodes };
