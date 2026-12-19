import { Router } from 'express';
import {
  addDays,
  learningLogCreateSchema,
  learningLogUpdateSchema,
  roadmapItemCreateSchema,
  roadmapItemUpdateSchema,
  skillCreateSchema,
  skillUpdateSchema,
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
  normalizeName,
  notFound,
  pageOptions,
  paginated,
  paginationArgs,
  validate,
} from '../lib/http';
import { requireAuth } from '../lib/auth';
import { evaluateAchievements } from '../services/achievements';

export const learningRouter = Router();
learningRouter.use(requireAuth);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function userToday(userId: string) {
  const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
  return { today: todayInTimezone(profile.timezone), timezone: profile.timezone };
}

function rangeFromQuery(query: Record<string, unknown>, today: string, defaultDays: number) {
  const fromRaw = firstParam(query.from);
  const toRaw = firstParam(query.to);
  const to = toRaw && DATE_RE.test(toRaw) ? toRaw : today;
  const from = fromRaw && DATE_RE.test(fromRaw) ? fromRaw : addDays(to, -(defaultDays - 1));
  if (from > to) throw badRequest('from must be on or before to.');
  return { from, to };
}

// ───────────────────────────── Dashboard & stats ─────────────────────────────

learningRouter.get(
  '/learning/summary',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const { today } = await userToday(userId);
    const { from, to } = rangeFromQuery(req.query as Record<string, unknown>, today, 7);
    const dateFilter = { gte: dateOnly(from), lt: dateOnly(addDays(to, 1)) };
    const [logs, skills, roadmap, allLogs] = await Promise.all([
      prisma.learningLog.findMany({ where: { userId, deletedAt: null, occurredOn: dateFilter }, include: { skill: true, roadmapItem: true }, orderBy: { occurredOn: 'desc' } }),
      prisma.skill.findMany({ where: { userId, archivedAt: null }, orderBy: { name: 'asc' } }),
      prisma.roadmapItem.findMany({ where: { userId, deletedAt: null } }),
      prisma.learningLog.findMany({ where: { userId, deletedAt: null }, include: { skill: true, roadmapItem: true }, orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }] }),
    ]);
    const totalMinutes = logs.reduce((sum, l) => sum + l.minutes, 0);
    const byDay = new Map<string, number>();
    for (const log of logs) {
      const key = log.occurredOn.toISOString().slice(0, 10);
      byDay.set(key, (byDay.get(key) ?? 0) + log.minutes);
    }
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(today, i - 6);
      return { date: day, minutes: byDay.get(day) ?? 0 };
    });
    return dataResponse(res, {
      period: { from, to },
      weeklyMinutes: totalMinutes,
      weeklyHours: Math.round((totalMinutes / 60) * 10) / 10,
      skillsCount: skills.length,
      roadmap: {
        total: roadmap.length,
        completed: roadmap.filter((r) => r.status === 'completed').length,
      },
      days,
      recentSessions: allLogs.slice(0, 5),
      skills,
    });
  }),
);

learningRouter.get(
  '/learning/stats',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const { today } = await userToday(userId);
    const { from, to } = rangeFromQuery(req.query as Record<string, unknown>, today, 30);
    const skillId = firstParam(req.query.skillId);
    const where = {
      userId,
      deletedAt: null,
      occurredOn: { gte: dateOnly(from), lt: dateOnly(addDays(to, 1)) },
      ...(skillId ? { skillId } : {}),
    };
    const [logs, skills, roadmap] = await Promise.all([
      prisma.learningLog.findMany({ where, include: { skill: true } }),
      prisma.skill.findMany({ where: { userId, ...(skillId ? { id: skillId } : {}) } }),
      prisma.roadmapItem.findMany({
        where: { userId, deletedAt: null, ...(skillId ? { skillId } : {}) },
        select: { id: true, skillId: true, status: true },
      }),
    ]);
    if (skillId && skills.length === 0) throw notFound('Skill');
    const totalMinutes = logs.reduce((sum, l) => sum + l.minutes, 0);
    const bySkillMap = new Map<string | null, number>();
    for (const log of logs) bySkillMap.set(log.skillId, (bySkillMap.get(log.skillId) ?? 0) + log.minutes);
    const bySkill = Array.from(bySkillMap.entries()).map(([id, minutes]) => {
      const skill = skills.find((s) => s.id === id);
      return { skillId: id, skillName: skill?.name ?? 'Unassigned', minutes, hours: Math.round((minutes / 60) * 10) / 10 };
    }).sort((a, b) => b.minutes - a.minutes);
    const topics = {
      total: roadmap.length,
      completed: roadmap.filter((r) => r.status === 'completed').length,
      inProgress: roadmap.filter((r) => r.status === 'in_progress').length,
    };
    return dataResponse(res, {
      period: { from, to },
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      sessionCount: logs.length,
      hasData: logs.length > 0,
      bySkill,
      topics,
      topicCompletionRate: topics.total > 0 ? Math.round((topics.completed / topics.total) * 100) : null,
    });
  }),
);

// ───────────────────────────── Skills ─────────────────────────────

learningRouter.get(
  '/skills',
  asyncHandler(async (req, res) => {
    const includeArchived = req.query.includeArchived === 'true';
    const rows = await prisma.skill.findMany({
      where: { userId: req.user!.userId, ...(includeArchived ? {} : { archivedAt: null }) },
      orderBy: { name: 'asc' },
    });
    return dataResponse(res, rows);
  }),
);

learningRouter.post(
  '/skills',
  asyncHandler(async (req, res) => {
    const body = validate(skillCreateSchema, req.body);
    const userId = req.user!.userId;
    const normalized = normalizeName(body.name);
    const existing = await prisma.skill.findUnique({ where: { userId_normalizedName: { userId, normalizedName: normalized } } });
    if (existing) {
      if (existing.archivedAt) {
        const restored = await prisma.skill.update({ where: { id: existing.id }, data: { archivedAt: null, name: body.name, level: body.level, target: body.target, version: { increment: 1 } } });
        return dataResponse(res, restored, 201);
      }
      throw conflict(errorCodes.DUPLICATE, 'A skill with that name already exists.');
    }
    const created = await prisma.skill.create({ data: { userId, name: body.name, normalizedName: normalized, level: body.level, target: body.target } });
    return dataResponse(res, created, 201);
  }),
);

learningRouter.get(
  '/skills/:id',
  asyncHandler(async (req, res) => {
    const skill = await prisma.skill.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!skill) throw notFound('Skill');
    const [roadmapItems, logs] = await Promise.all([
      prisma.roadmapItem.findMany({ where: { userId: req.user!.userId, skillId: skill.id, deletedAt: null }, orderBy: { position: 'asc' } }),
      prisma.learningLog.findMany({ where: { userId: req.user!.userId, skillId: skill.id, deletedAt: null }, orderBy: { occurredOn: 'desc' }, take: 30 }),
    ]);
    return dataResponse(res, { ...skill, roadmapItems, logs });
  }),
);

learningRouter.patch(
  '/skills/:id',
  asyncHandler(async (req, res) => {
    const body = validate(skillUpdateSchema, req.body);
    const existing = await prisma.skill.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Skill');
    assertVersion(existing.version, body.expectedVersion);
    const normalized = body.name ? normalizeName(body.name) : existing.normalizedName;
    if (body.name) {
      const duplicate = await prisma.skill.findFirst({ where: { userId: existing.userId, normalizedName: normalized, id: { not: existing.id } } });
      if (duplicate) throw conflict(errorCodes.DUPLICATE, 'A skill with that name already exists.');
    }
    const updated = await prisma.skill.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name, normalizedName: normalized } : {}),
        ...(body.level !== undefined ? { level: body.level } : {}),
        ...(body.target !== undefined ? { target: body.target } : {}),
        ...(body.archived !== undefined ? { archivedAt: body.archived ? existing.archivedAt ?? new Date() : null } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

learningRouter.delete(
  '/skills/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.skill.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Skill');
    const [logs, items] = await Promise.all([
      prisma.learningLog.count({ where: { skillId: existing.id, userId: existing.userId } }),
      prisma.roadmapItem.count({ where: { skillId: existing.id, userId: existing.userId } }),
    ]);
    if (logs > 0 || items > 0) {
      await prisma.skill.update({ where: { id: existing.id }, data: { archivedAt: existing.archivedAt ?? new Date(), version: { increment: 1 } } });
    } else {
      await prisma.skill.delete({ where: { id: existing.id } });
    }
    return res.status(204).send();
  }),
);

// ───────────────────────────── Roadmap ─────────────────────────────

learningRouter.get(
  '/roadmap-items',
  asyncHandler(async (req, res) => {
    const skillId = firstParam(req.query.skillId);
    const status = firstParam(req.query.status);
    const rows = await prisma.roadmapItem.findMany({
      where: {
        userId: req.user!.userId,
        deletedAt: null,
        ...(skillId ? { skillId } : {}),
        ...(status ? { status } : {}),
      },
      include: { skill: { select: { id: true, name: true } } },
      orderBy: [{ skillId: 'asc' }, { position: 'asc' }, { createdAt: 'asc' }],
    });
    return dataResponse(res, rows);
  }),
);

learningRouter.post(
  '/roadmap-items',
  asyncHandler(async (req, res) => {
    const body = validate(roadmapItemCreateSchema, req.body);
    const userId = req.user!.userId;
    if (body.skillId) {
      const skill = await prisma.skill.findFirst({ where: { id: body.skillId, userId } });
      if (!skill) throw badRequest('Skill was not found.', { skillId: ['Skill not found'] });
    }
    const max = await prisma.roadmapItem.aggregate({ where: { userId, skillId: body.skillId ?? null, deletedAt: null }, _max: { position: true } });
    const created = await prisma.roadmapItem.create({
      data: {
        userId,
        skillId: body.skillId ?? null,
        title: body.title,
        description: body.description ?? null,
        resourceUrl: body.resourceUrl ?? null,
        status: body.status,
        position: (max._max.position ?? -1) + 1,
        completedAt: body.status === 'completed' ? new Date() : null,
      },
      include: { skill: { select: { id: true, name: true } } },
    });
    return dataResponse(res, created, 201);
  }),
);

learningRouter.get(
  '/roadmap-items/:id',
  asyncHandler(async (req, res) => {
    const item = await prisma.roadmapItem.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!item) throw notFound('Roadmap item');
    return dataResponse(res, item);
  }),
);

learningRouter.patch(
  '/roadmap-items/:id',
  asyncHandler(async (req, res) => {
    const body = validate(roadmapItemUpdateSchema, req.body);
    const userId = req.user!.userId;
    const existing = await prisma.roadmapItem.findFirst({ where: { id: String(req.params.id), userId, deletedAt: null } });
    if (!existing) throw notFound('Roadmap item');
    assertVersion(existing.version, body.expectedVersion);
    if (body.skillId) {
      const skill = await prisma.skill.findFirst({ where: { id: body.skillId, userId } });
      if (!skill) throw badRequest('Skill was not found.', { skillId: ['Skill not found'] });
    }
    const nextStatus = body.status ?? existing.status;
    const updated = await prisma.$transaction(async (tx) => {
      const item = await tx.roadmapItem.update({
        where: { id: existing.id },
        data: {
          ...(body.skillId !== undefined ? { skillId: body.skillId } : {}),
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.resourceUrl !== undefined ? { resourceUrl: body.resourceUrl } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(nextStatus === 'completed' && existing.status !== 'completed' ? { completedAt: new Date() } : {}),
          ...(nextStatus !== 'completed' ? { completedAt: null } : {}),
          version: { increment: 1 },
        },
      });
      if (body.position !== undefined) {
        const siblings = await tx.roadmapItem.findMany({
          where: { userId, skillId: item.skillId, deletedAt: null },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        });
        const ordered = siblings.filter((s) => s.id !== item.id);
        const target = Math.max(0, Math.min(ordered.length, body.position));
        ordered.splice(target, 0, item);
        for (let i = 0; i < ordered.length; i += 1) {
          if (ordered[i]!.position !== i) {
            await tx.roadmapItem.update({ where: { id: ordered[i]!.id }, data: { position: i } });
          }
        }
      }
      return tx.roadmapItem.findUniqueOrThrow({ where: { id: item.id }, include: { skill: { select: { id: true, name: true } } } });
    });
    return dataResponse(res, updated);
  }),
);

learningRouter.delete(
  '/roadmap-items/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.roadmapItem.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Roadmap item');
    await prisma.roadmapItem.update({ where: { id: existing.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Learning logs ─────────────────────────────

learningRouter.get(
  '/learning-logs',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const page = pageOptions(req.query as Record<string, unknown>);
    const skillId = firstParam(req.query.skillId);
    const from = firstParam(req.query.from);
    const to = firstParam(req.query.to);
    const eventType = firstParam(req.query.eventType);
    if (eventType === 'session') return dataResponse(res, []);
    const rows = await prisma.learningLog.findMany({
      where: {
        userId,
        deletedAt: null,
        ...(skillId ? { skillId } : {}),
        ...(from || to
          ? {
              occurredOn: {
                ...(from && DATE_RE.test(from) ? { gte: dateOnly(from) } : {}),
                ...(to && DATE_RE.test(to) ? { lt: dateOnly(addDays(to, 1)) } : {}),
              },
            }
          : {}),
      },
      include: { skill: true, roadmapItem: true },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
      ...paginationArgs(page),
    });
    return res.json(paginated(rows, page.limit));
  }),
);

learningRouter.post(
  '/learning-logs',
  asyncHandler(async (req, res) => {
    const body = validate(learningLogCreateSchema, req.body);
    const userId = req.user!.userId;
    if (body.skillId) {
      const skill = await prisma.skill.findFirst({ where: { id: body.skillId, userId } });
      if (!skill) throw badRequest('Skill was not found.', { skillId: ['Skill not found'] });
    }
    if (body.roadmapItemId) {
      const item = await prisma.roadmapItem.findFirst({ where: { id: body.roadmapItemId, userId, deletedAt: null } });
      if (!item) throw badRequest('Roadmap topic was not found.', { roadmapItemId: ['Topic not found'] });
    }
    const { today } = await userToday(userId);
    const created = await prisma.learningLog.create({
      data: {
        userId,
        skillId: body.skillId ?? null,
        roadmapItemId: body.roadmapItemId ?? null,
        minutes: body.minutes,
        occurredOn: dateOnly(body.occurredOn ?? today),
        notes: body.notes ?? null,
      },
      include: { skill: true, roadmapItem: true },
    });
    await evaluateAchievements(userId, 'learning_logged');
    return dataResponse(res, created, 201);
  }),
);

learningRouter.get(
  '/learning-logs/:id',
  asyncHandler(async (req, res) => {
    const log = await prisma.learningLog.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null }, include: { skill: true, roadmapItem: true } });
    if (!log) throw notFound('Learning log');
    return dataResponse(res, log);
  }),
);

learningRouter.patch(
  '/learning-logs/:id',
  asyncHandler(async (req, res) => {
    const body = validate(learningLogUpdateSchema, req.body);
    const userId = req.user!.userId;
    const existing = await prisma.learningLog.findFirst({ where: { id: String(req.params.id), userId, deletedAt: null } });
    if (!existing) throw notFound('Learning log');
    assertVersion(existing.version, body.expectedVersion);
    if (body.skillId) {
      const skill = await prisma.skill.findFirst({ where: { id: body.skillId, userId } });
      if (!skill) throw badRequest('Skill was not found.', { skillId: ['Skill not found'] });
    }
    if (body.roadmapItemId) {
      const item = await prisma.roadmapItem.findFirst({ where: { id: body.roadmapItemId, userId, deletedAt: null } });
      if (!item) throw badRequest('Roadmap topic was not found.', { roadmapItemId: ['Topic not found'] });
    }
    const updated = await prisma.learningLog.update({
      where: { id: existing.id },
      data: {
        ...(body.skillId !== undefined ? { skillId: body.skillId } : {}),
        ...(body.roadmapItemId !== undefined ? { roadmapItemId: body.roadmapItemId } : {}),
        ...(body.minutes !== undefined ? { minutes: body.minutes } : {}),
        ...(body.occurredOn !== undefined ? { occurredOn: dateOnly(body.occurredOn) } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        version: { increment: 1 },
      },
      include: { skill: true, roadmapItem: true },
    });
    return dataResponse(res, updated);
  }),
);

learningRouter.delete(
  '/learning-logs/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.learningLog.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Learning log');
    await prisma.learningLog.update({ where: { id: existing.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);
