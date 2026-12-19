import { Router } from 'express';
import { z } from 'zod';
import { dateOnly } from '../lib/http';
import { prisma } from '../lib/prisma';
import { asyncHandler, badRequest, dataResponse, notFound, serialize, validate } from '../lib/http';
import { requireAuth } from '../lib/auth';
import { ensureStaticContent } from '../services/staticContent';

export const achievementsRouter = Router();
achievementsRouter.use(requireAuth);

achievementsRouter.get(
  '/achievements',
  asyncHandler(async (req, res) => {
    await ensureStaticContent();
    const userId = req.user!.userId;
    const [achievements, badgesTotal] = await Promise.all([
      prisma.achievement.findMany({ where: { userId }, include: { badge: true }, orderBy: { earnedAt: 'desc' } }),
      prisma.badge.count({ where: { active: true } }),
    ]);
    return dataResponse(res, {
      achievements: serialize(achievements.map((a) => ({ ...a, earned: true }))),
      totalEarned: achievements.length,
      badgesTotal,
      stars: achievements.length * 10,
    });
  }),
);

achievementsRouter.get(
  '/achievements/:id',
  asyncHandler(async (req, res) => {
    const achievement = await prisma.achievement.findFirst({
      where: { id: String(req.params.id), userId: req.user!.userId },
      include: { badge: true },
    });
    if (!achievement) throw notFound('Achievement');
    return dataResponse(res, achievement);
  }),
);

achievementsRouter.patch(
  '/achievements/:id',
  asyncHandler(async (req, res) => {
    const body = validate(z.object({ celebrated: z.boolean().optional() }), req.body);
    const existing = await prisma.achievement.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Achievement');
    const updated = await prisma.achievement.update({
      where: { id: existing.id },
      data: {
        ...(body.celebrated ? { celebratedAt: existing.celebratedAt ?? new Date() } : {}),
        version: { increment: 1 },
      },
      include: { badge: true },
    });
    return dataResponse(res, updated);
  }),
);

achievementsRouter.get(
  '/badges',
  asyncHandler(async (req, res) => {
    await ensureStaticContent();
    const userId = req.user!.userId;
    const onlyEarned = req.query.earned === 'true';
    const [badges, achievements] = await Promise.all([
      prisma.badge.findMany({ where: { active: true }, orderBy: [{ criteriaVersion: 'asc' }, { name: 'asc' }] }),
      prisma.achievement.findMany({ where: { userId } }),
    ]);
    const byBadge = new Map(achievements.map((a) => [a.badgeId, a]));
    const rows = badges
      .map((badge) => {
        const achievement = byBadge.get(badge.id);
        return { ...badge, earned: Boolean(achievement), earnedAt: achievement?.earnedAt ?? null, achievementId: achievement?.id ?? null, celebratedAt: achievement?.celebratedAt ?? null };
      })
      .filter((row) => !onlyEarned || row.earned);
    return dataResponse(res, rows);
  }),
);

achievementsRouter.get(
  '/badges/:id',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const badge = await prisma.badge.findFirst({ where: { id: String(req.params.id), active: true } });
    if (!badge) throw notFound('Badge');
    const achievement = await prisma.achievement.findUnique({ where: { userId_eventKey: { userId, eventKey: badge.key } } });
    return dataResponse(res, { ...badge, earned: Boolean(achievement), earnedAt: achievement?.earnedAt ?? null, achievementId: achievement?.id ?? null });
  }),
);

function parseDate(value: unknown, fallback: string): Date {
  const text = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;
  return dateOnly(text);
}

achievementsRouter.get(
  '/progress',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const now = new Date();
    const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
    const defaultTo = now.toISOString().slice(0, 10);
    const fromText = typeof req.query.from === 'string' ? req.query.from : defaultFrom;
    const toText = typeof req.query.to === 'string' ? req.query.to : defaultTo;
    if (fromText > toText) throw badRequest('from must be on or before to.');
    const from = parseDate(req.query.from, defaultFrom);
    const to = parseDate(req.query.to, defaultTo);
    const toExclusive = new Date(to.getTime() + 86400000);
    const fromIso = new Date(from.getTime() + 12 * 3600000);
    const toIso = fromIso; // avoid unused complexity

    const [tasksCompleted, tasksCreated, habitLogs, learningAgg, focusAgg, goalsCreated, goalsCompleted, transactionsCreated] = await Promise.all([
      prisma.task.count({ where: { userId, status: 'completed', completedAt: { gte: from, lt: toExclusive }, deletedAt: null } }),
      prisma.task.count({ where: { userId, createdAt: { gte: from, lt: toExclusive }, deletedAt: null } }),
      prisma.habitLog.count({ where: { userId, localDate: { gte: from, lt: toExclusive } } }),
      prisma.learningLog.aggregate({ where: { userId, occurredOn: { gte: from, lt: toExclusive }, deletedAt: null }, _sum: { minutes: true } }),
      prisma.focusSession.aggregate({ where: { userId, status: 'completed', startedAt: { gte: from, lt: toExclusive } }, _sum: { elapsedSeconds: true } }),
      prisma.goal.count({ where: { userId, createdAt: { gte: from, lt: toExclusive }, deletedAt: null } }),
      prisma.goal.count({ where: { userId, status: 'completed', deletedAt: null } }),
      prisma.transaction.count({ where: { userId, createdAt: { gte: from, lt: toExclusive }, deletedAt: null } }),
    ]);

    return dataResponse(res, {
      period: { from: fromText, to: toText },
      tasks: { created: tasksCreated, completed: tasksCompleted, completionRate: tasksCreated > 0 ? Math.round((tasksCompleted / tasksCreated) * 100) : null },
      habits: { logsRecorded: habitLogs },
      learning: { minutes: learningAgg._sum.minutes ?? 0, hours: Math.round(((learningAgg._sum.minutes ?? 0) / 60) * 10) / 10 },
      focus: { sessionsMinutes: Math.round((focusAgg._sum.elapsedSeconds ?? 0) / 60) },
      goals: { created: goalsCreated, completedTotal: goalsCompleted },
      finance: { transactionsRecorded: transactionsCreated },
      note: 'Progress is derived from your real records. There is no arbitrary life score.',
    });
  }),
);
