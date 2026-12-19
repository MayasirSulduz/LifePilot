import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { addDays, todayInTimezone, errorCodes, focusStartSchema, focusUpdateSchema, subtaskCreateSchema, subtaskUpdateSchema, taskCreateSchema, taskUpdateSchema } from '@lifepilot/shared';
import { prisma } from '../lib/prisma';
import {
  asyncHandler,
  assertVersion,
  badRequest,
  conflict,
  dataResponse,
  dateOnly,
  firstParam,
  notFound,
  pageOptions,
  paginated,
  paginationArgs,
  parseBooleanQuery,
  serialize,
  validate,
} from '../lib/http';
import { requireAuth } from '../lib/auth';
import { evaluateAchievements } from '../services/achievements';
import { materializeRecurringTasks } from '../services/recurrence';

export const tasksRouter = Router();
tasksRouter.use(requireAuth);

function parseLocalDateParam(value: unknown): string | undefined {
  const text = firstParam(value);
  return text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : undefined;
}

tasksRouter.get(
  '/tasks',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    await materializeRecurringTasks(userId);
    const page = pageOptions(req.query as Record<string, unknown>);
    const q = firstParam(req.query.q)?.trim();
    const view = firstParam(req.query.view);
    const status = firstParam(req.query.status);
    const priority = firstParam(req.query.priority);
    const from = parseLocalDateParam(req.query.from);
    const to = parseLocalDateParam(req.query.to);
    const updatedSince = firstParam(req.query.updatedSince);
    const includeDeleted = parseBooleanQuery(req.query.includeDeleted) === true;
    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
    const today = todayInTimezone(profile.timezone);
    const where: Record<string, unknown> = { userId };
    if (!includeDeleted) where.deletedAt = null;
    if (status) where.status = status;
    else if (view === 'completed') where.status = 'completed';
    else if (view === 'today') {
      where.status = 'open';
      where.OR = [
        { dueOn: { lte: dateOnly(today) } },
        { dueAt: { lt: dateOnly(addDays(today, 1)) } },
      ];
    } else if (view !== 'all') {
      where.status = { not: 'archived' };
    }
    if (priority) where.priority = priority;
    if (q) {
      where.AND = [
        ...((where.AND as unknown[]) ?? []),
        { OR: [{ title: { contains: q, mode: 'insensitive' } }, { description: { contains: q, mode: 'insensitive' } }] },
      ];
    }
    if (from || to) {
      const dateFilter: Record<string, Date> = {};
      if (from) dateFilter.gte = dateOnly(from);
      if (to) dateFilter.lt = dateOnly(addDays(to, 1));
      where.AND = [
        ...((where.AND as unknown[]) ?? []),
        { OR: [{ dueOn: dateFilter }, { dueAt: dateFilter }] },
      ];
    }
    if (updatedSince) {
      const parsed = new Date(updatedSince);
      if (!Number.isNaN(parsed.getTime())) where.updatedAt = { gte: parsed };
    }

    const rows = await prisma.task.findMany({
      where: where as never,
      orderBy: [{ status: 'asc' }, { dueOn: 'asc' }, { dueAt: 'asc' }, { createdAt: 'desc' }],
      include: { subtasks: { orderBy: { position: 'asc' } } },
      ...paginationArgs(page),
    });
    return res.json(paginated(rows, page.limit));
  }),
);

tasksRouter.post(
  '/tasks',
  asyncHandler(async (req, res) => {
    const body = validate(taskCreateSchema, req.body);
    const userId = req.user!.userId;
    if (body.id) {
      const existing = await prisma.task.findUnique({ where: { id: body.id } });
      if (existing) {
        if (existing.userId !== userId) throw conflict(errorCodes.DUPLICATE, 'Task id already in use.');
        return dataResponse(res, existing, 200);
      }
    }
    const id = body.id ?? randomUUID();
    const status = body.status ?? 'open';
    const created = await prisma.task.create({
      data: {
        id,
        userId,
        title: body.title,
        description: body.description ?? null,
        dueAt: body.dueAt ? new Date(body.dueAt) : null,
        dueOn: body.dueOn ? dateOnly(body.dueOn) : null,
        priority: body.priority,
        status,
        recurrence: body.recurrence ? (body.recurrence as object) : undefined,
        seriesId: body.recurrence ? id : null,
        occurrenceOn: body.dueOn ? dateOnly(body.dueOn) : body.dueAt ? dateOnly(body.dueAt.slice(0, 10)) : body.recurrence ? dateOnly(todayInTimezone('Asia/Kolkata')) : null,
        completedAt: status === 'completed' ? new Date() : null,
      },
    });
    if (status === 'completed') await evaluateAchievements(userId, 'task_completed');
    if (body.recurrence) await materializeRecurringTasks(userId);
    return dataResponse(res, created, 201);
  }),
);

tasksRouter.get('/tasks/:id', asyncHandler(async (req, res) => {
  const task = await prisma.task.findFirst({
    where: { id: String(req.params.id), userId: req.user!.userId, ...(parseBooleanQuery(req.query.includeDeleted) === true ? {} : { deletedAt: null }) },
    include: { subtasks: { orderBy: { position: 'asc' } } },
  });
  if (!task) throw notFound('Task');
  return dataResponse(res, task);
}));

tasksRouter.patch(
  '/tasks/:id',
  asyncHandler(async (req, res) => {
    const body = validate(taskUpdateSchema, req.body);
    const userId = req.user!.userId;
    const existing = await prisma.task.findFirst({ where: { id: String(req.params.id), userId, deletedAt: null } });
    if (!existing) throw notFound('Task');
    assertVersion(existing.version, body.expectedVersion);
    const nextStatus = body.status ?? existing.status;
    const updated = await prisma.task.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.dueAt !== undefined ? { dueAt: body.dueAt ? new Date(body.dueAt) : null } : {}),
        ...(body.dueOn !== undefined ? { dueOn: body.dueOn ? dateOnly(body.dueOn) : null, occurrenceOn: body.dueOn ? dateOnly(body.dueOn) : existing.occurrenceOn } : {}),
        ...(body.priority !== undefined ? { priority: body.priority } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.recurrence !== undefined ? { recurrence: body.recurrence ? (body.recurrence as object) : Prisma.DbNull } : {}),
        ...(nextStatus === 'completed' && existing.status !== 'completed' ? { completedAt: new Date() } : {}),
        ...(nextStatus !== 'completed' ? { completedAt: null } : {}),
        version: { increment: 1 },
      },
      include: { subtasks: { orderBy: { position: 'asc' } } },
    });
    if (nextStatus === 'completed' && existing.status !== 'completed') await evaluateAchievements(userId, 'task_completed');
    return dataResponse(res, updated);
  }),
);

tasksRouter.delete(
  '/tasks/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.task.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Task');
    await prisma.task.update({ where: { id: existing.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Subtasks ─────────────────────────────

tasksRouter.get(
  '/tasks/:id/subtasks',
  asyncHandler(async (req, res) => {
    const task = await prisma.task.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!task) throw notFound('Task');
    const rows = await prisma.subtask.findMany({ where: { taskId: task.id, userId: req.user!.userId }, orderBy: { position: 'asc' } });
    return dataResponse(res, rows);
  }),
);

tasksRouter.post(
  '/tasks/:id/subtasks',
  asyncHandler(async (req, res) => {
    const body = validate(subtaskCreateSchema, req.body);
    const task = await prisma.task.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!task) throw notFound('Task');
    if (body.id) {
      const existing = await prisma.subtask.findUnique({ where: { id: body.id } });
      if (existing) {
        if (existing.userId !== req.user!.userId) throw conflict(errorCodes.DUPLICATE, 'Subtask id already in use.');
        return dataResponse(res, existing, 200);
      }
    }
    const created = await prisma.subtask.create({
      data: { id: body.id ?? randomUUID(), userId: req.user!.userId, taskId: task.id, title: body.title, position: body.position },
    });
    return dataResponse(res, created, 201);
  }),
);

tasksRouter.patch(
  '/subtasks/:id',
  asyncHandler(async (req, res) => {
    const body = validate(subtaskUpdateSchema, req.body);
    const existing = await prisma.subtask.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Subtask');
    assertVersion(existing.version, body.expectedVersion);
    const updated = await prisma.subtask.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.completed !== undefined ? { completed: body.completed } : {}),
        ...(body.position !== undefined ? { position: body.position } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

tasksRouter.delete(
  '/subtasks/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.subtask.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Subtask');
    await prisma.subtask.delete({ where: { id: existing.id } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Focus sessions ─────────────────────────────

function activeElapsed(session: { elapsedSeconds: number; resumedAt: Date | null; status: string }, now = new Date()) {
  if (session.status === 'running' && session.resumedAt) {
    return session.elapsedSeconds + Math.max(0, Math.floor((now.getTime() - session.resumedAt.getTime()) / 1000));
  }
  return session.elapsedSeconds;
}

function serializeFocus<T extends { elapsedSeconds: number; resumedAt: Date | null; status: string }>(session: T) {
  return { ...session, elapsedSeconds: activeElapsed(session) };
}

tasksRouter.get(
  '/focus-sessions',
  asyncHandler(async (req, res) => {
    const page = pageOptions(req.query as Record<string, unknown>);
    const status = firstParam(req.query.status);
    const rows = await prisma.focusSession.findMany({
      where: { userId: req.user!.userId, ...(status ? { status } : {}) },
      orderBy: { startedAt: 'desc' },
      ...paginationArgs(page),
    });
    const hasMore = rows.length > page.limit;
    const data = (hasMore ? rows.slice(0, page.limit) : rows).map((row) => serializeFocus(row));
    return res.json(serialize({ data, nextCursor: hasMore ? data[data.length - 1]?.id ?? null : null }));
  }),
);

tasksRouter.post(
  '/focus-sessions',
  asyncHandler(async (req, res) => {
    const body = validate(focusStartSchema, req.body);
    const userId = req.user!.userId;
    if (body.id) {
      const existing = await prisma.focusSession.findUnique({ where: { id: body.id } });
      if (existing) {
        if (existing.userId !== userId) throw conflict(errorCodes.DUPLICATE, 'Focus session id already in use.');
        return dataResponse(res, serializeFocus(existing), 200);
      }
    }
    if (body.taskId) {
      const task = await prisma.task.findFirst({ where: { id: body.taskId, userId, deletedAt: null } });
      if (!task) throw badRequest('Linked task was not found.', { taskId: ['Task not found'] });
    }
    const status = body.status ?? (body.endedAt ? 'completed' : 'running');
    const startedAt = body.startedAt ? new Date(body.startedAt) : new Date();
    const created = await prisma.focusSession.create({
      data: {
        id: body.id ?? randomUUID(),
        userId,
        taskId: body.taskId ?? null,
        startedAt,
        endedAt: body.endedAt ? new Date(body.endedAt) : status === 'running' || status === 'paused' ? null : new Date(),
        elapsedSeconds: body.elapsedSeconds,
        status,
        resumedAt: status === 'running' ? startedAt : null,
        pausedAt: status === 'paused' ? new Date() : null,
      },
    });
    if (status === 'completed') await evaluateAchievements(userId, 'focus_completed');
    return dataResponse(res, serializeFocus(created), 201);
  }),
);

tasksRouter.get(
  '/focus-sessions/:id',
  asyncHandler(async (req, res) => {
    const session = await prisma.focusSession.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!session) throw notFound('Focus session');
    return dataResponse(res, serializeFocus(session));
  }),
);

tasksRouter.patch(
  '/focus-sessions/:id',
  asyncHandler(async (req, res) => {
    const body = validate(focusUpdateSchema, req.body);
    const userId = req.user!.userId;
    const existing = await prisma.focusSession.findFirst({ where: { id: String(req.params.id), userId } });
    if (!existing) throw notFound('Focus session');
    if (['completed', 'cancelled'].includes(existing.status)) throw conflict(errorCodes.CONFLICT, 'This focus session is already finished.');
    const now = new Date();
    const nextStatus = body.status ?? existing.status;
    let elapsed = body.elapsedSeconds ?? activeElapsed(existing, now);
    let resumedAt: Date | null = existing.resumedAt;
    let pausedAt: Date | null = existing.pausedAt;
    let endedAt: Date | null = existing.endedAt;

    if (nextStatus === 'paused' && existing.status !== 'paused') {
      elapsed = body.elapsedSeconds ?? activeElapsed(existing, now);
      resumedAt = null;
      pausedAt = now;
    } else if (nextStatus === 'running' && existing.status !== 'running') {
      pausedAt = null;
      resumedAt = now;
      endedAt = null;
    } else if (['completed', 'cancelled'].includes(nextStatus)) {
      elapsed = body.elapsedSeconds ?? activeElapsed(existing, now);
      resumedAt = null;
      pausedAt = null;
      endedAt = body.endedAt ? new Date(body.endedAt) : now;
    } else if (nextStatus === 'running' && body.elapsedSeconds !== undefined) {
      elapsed = body.elapsedSeconds;
      resumedAt = now;
    }
    elapsed = Math.max(0, elapsed);
    const updated = await prisma.focusSession.update({
      where: { id: existing.id },
      data: { status: nextStatus, elapsedSeconds: elapsed, resumedAt, pausedAt, endedAt, version: { increment: 1 } },
    });
    if (nextStatus === 'completed' && existing.status !== 'completed') await evaluateAchievements(userId, 'focus_completed');
    return dataResponse(res, serializeFocus(updated));
  }),
);

tasksRouter.delete(
  '/focus-sessions/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.focusSession.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Focus session');
    await prisma.focusSession.delete({ where: { id: existing.id } });
    return res.status(204).send();
  }),
);
