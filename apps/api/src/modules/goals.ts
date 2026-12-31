import { Router } from 'express';
import { Prisma } from '@prisma/client';
import {
  goalCreateSchema,
  goalLogCreateSchema,
  goalUpdateSchema,
  milestoneCreateSchema,
  milestoneUpdateSchema,
  todayInTimezone,
} from '@lifepilot/shared';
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
  serialize,
  validate,
} from '../lib/http';
import { requireAuth } from '../lib/auth';
import { evaluateAchievements } from '../services/achievements';

export const goalsRouter = Router();
goalsRouter.use(requireAuth);

function withProgress<T extends { target: unknown; logs?: Array<{ delta: unknown; deletedAt?: Date | null }> }>(goal: T) {
  const logs = (goal.logs ?? []).filter((l) => !l.deletedAt);
  const current = logs.reduce((sum, l) => sum + Number(l.delta), 0);
  const target = Number(goal.target);
  return {
    ...goal,
    target,
    current: Math.round(current * 100) / 100,
    remaining: Math.max(0, Math.round((target - current) * 100) / 100),
    progressPercent: target > 0 ? Math.max(0, Math.round((current / target) * 100)) : 0,
    logs: logs.map((l) => ({ ...l, delta: Number(l.delta) })),
  };
}

goalsRouter.get(
  '/goals',
  asyncHandler(async (req, res) => {
    const status = firstParam(req.query.status);
    const includeArchived = firstParam(req.query.includeArchived) === 'true';
    const rows = await prisma.goal.findMany({
      where: {
        userId: req.user!.userId,
        deletedAt: null,
        ...(includeArchived ? {} : { status: { not: 'archived' } }),
        ...(status ? { status } : {}),
      },
      include: {
        milestones: { orderBy: { position: 'asc' } },
        logs: { where: { deletedAt: null }, orderBy: { occurredOn: 'desc' } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });
    return dataResponse(res, rows.map((g) => withProgress(g)));
  }),
);

goalsRouter.post(
  '/goals',
  asyncHandler(async (req, res) => {
    const body = validate(goalCreateSchema, req.body);
    const created = await prisma.goal.create({
      data: {
        userId: req.user!.userId,
        title: body.title,
        description: body.description ?? null,
        target: body.target.toFixed(2),
        unit: body.unit,
        deadline: body.deadline ? dateOnly(body.deadline) : null,
        status: body.status,
      },
      include: { milestones: true, logs: true },
    });
    await evaluateAchievements(req.user!.userId, 'goal_created');
    return dataResponse(res, withProgress(created), 201);
  }),
);

goalsRouter.get(
  '/goals/:id',
  asyncHandler(async (req, res) => {
    const goal = await prisma.goal.findFirst({
      where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null },
      include: {
        milestones: { orderBy: { position: 'asc' } },
        logs: { where: { deletedAt: null }, orderBy: { occurredOn: 'desc' } },
      },
    });
    if (!goal) throw notFound('Goal');
    return dataResponse(res, withProgress(goal));
  }),
);

goalsRouter.patch(
  '/goals/:id',
  asyncHandler(async (req, res) => {
    const body = validate(goalUpdateSchema, req.body);
    const userId = req.user!.userId;
    const existing = await prisma.goal.findFirst({ where: { id: String(req.params.id), userId, deletedAt: null } });
    if (!existing) throw notFound('Goal');
    assertVersion(existing.version, body.expectedVersion);
    const updated = await prisma.goal.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.target !== undefined ? { target: body.target.toFixed(2) } : {}),
        ...(body.unit !== undefined ? { unit: body.unit } : {}),
        ...(body.deadline !== undefined ? { deadline: body.deadline ? dateOnly(body.deadline) : null } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        version: { increment: 1 },
      },
      include: { milestones: { orderBy: { position: 'asc' } }, logs: { where: { deletedAt: null }, orderBy: { occurredOn: 'desc' } } },
    });
    return dataResponse(res, withProgress(updated));
  }),
);

goalsRouter.delete(
  '/goals/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.goal.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Goal');
    await prisma.goal.update({ where: { id: existing.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Goal logs ─────────────────────────────

goalsRouter.get(
  '/goals/:id/logs',
  asyncHandler(async (req, res) => {
    const goal = await prisma.goal.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!goal) throw notFound('Goal');
    const rows = await prisma.goalLog.findMany({ where: { userId: req.user!.userId, goalId: goal.id, deletedAt: null }, orderBy: { occurredOn: 'desc' } });
    return dataResponse(res, rows);
  }),
);

goalsRouter.post(
  '/goals/:id/logs',
  asyncHandler(async (req, res) => {
    const body = validate(goalLogCreateSchema, req.body);
    const userId = req.user!.userId;
    const goal = await prisma.goal.findFirst({ where: { id: String(req.params.id), userId, deletedAt: null } });
    if (!goal) throw notFound('Goal');
    if (goal.status === 'archived') throw conflict(errorCodes.CONFLICT, 'Archived goals cannot receive progress updates.');
    const idempotencyKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;
    if (idempotencyKey) {
      const existing = await prisma.goalLog.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
      if (existing) {
        if (existing.goalId !== goal.id) throw conflict(errorCodes.IDEMPOTENCY_MISMATCH, 'This idempotency key was used for another goal.');
        return dataResponse(res, existing, 200);
      }
    }
    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
    const totals = await prisma.goalLog.aggregate({
      where: { userId, goalId: goal.id, deletedAt: null },
      _sum: { delta: true },
    });
    const current = Number(totals._sum.delta ?? 0);
    if (current + body.delta < 0) {
      throw badRequest('Goal progress cannot become negative.', { delta: ['Progress cannot go below zero'] });
    }
    let created: Awaited<ReturnType<typeof prisma.goalLog.create>>;
    try {
      created = await prisma.goalLog.create({
        data: {
          userId,
          goalId: goal.id,
          delta: body.delta.toFixed(2),
          occurredOn: dateOnly(body.occurredOn ?? todayInTimezone(profile.timezone)),
          note: body.note ?? null,
          idempotencyKey: idempotencyKey ?? null,
        },
      });
    } catch (error) {
      if (idempotencyKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await prisma.goalLog.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
        if (existing) {
          if (existing.goalId !== goal.id) throw conflict(errorCodes.IDEMPOTENCY_MISMATCH, 'This idempotency key was used for another goal.');
          return dataResponse(res, existing, 200);
        }
      }
      throw error;
    }
    return dataResponse(res, created, 201);
  }),
);

goalsRouter.delete(
  '/goals/:id/logs/:logId',
  asyncHandler(async (req, res) => {
    const log = await prisma.goalLog.findFirst({ where: { id: String(req.params.logId), goalId: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!log) throw notFound('Goal log');
    await prisma.goalLog.update({ where: { id: log.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Milestones ─────────────────────────────

goalsRouter.get(
  '/goals/:id/milestones',
  asyncHandler(async (req, res) => {
    const goal = await prisma.goal.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!goal) throw notFound('Goal');
    const rows = await prisma.milestone.findMany({ where: { goalId: goal.id, userId: req.user!.userId }, orderBy: { position: 'asc' } });
    return dataResponse(res, rows);
  }),
);

goalsRouter.post(
  '/goals/:id/milestones',
  asyncHandler(async (req, res) => {
    const body = validate(milestoneCreateSchema, req.body);
    const goal = await prisma.goal.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!goal) throw notFound('Goal');
    const created = await prisma.milestone.create({
      data: {
        userId: req.user!.userId,
        goalId: goal.id,
        title: body.title,
        dueDate: body.dueDate ? dateOnly(body.dueDate) : null,
        position: body.position,
      },
    });
    return dataResponse(res, created, 201);
  }),
);

goalsRouter.patch(
  '/milestones/:id',
  asyncHandler(async (req, res) => {
    const body = validate(milestoneUpdateSchema, req.body);
    const existing = await prisma.milestone.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Milestone');
    assertVersion(existing.version, body.expectedVersion);
    const nextStatus = body.status ?? existing.status;
    const updated = await prisma.milestone.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.dueDate !== undefined ? { dueDate: body.dueDate ? dateOnly(body.dueDate) : null } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.position !== undefined ? { position: body.position } : {}),
        ...(nextStatus === 'completed' && existing.status !== 'completed' ? { completedAt: new Date() } : {}),
        ...(nextStatus !== 'completed' ? { completedAt: null } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

goalsRouter.delete(
  '/milestones/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.milestone.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Milestone');
    await prisma.milestone.delete({ where: { id: existing.id } });
    return res.status(204).send();
  }),
);
