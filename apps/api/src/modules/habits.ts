import { Router } from 'express';
import { addDays, habitCreateSchema, habitLogSchema, habitUpdateSchema, todayInTimezone } from '@lifepilot/shared';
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
  serialize,
  validate,
} from '../lib/http';
import { requireAuth } from '../lib/auth';
import { evaluateAchievements } from '../services/achievements';
import { computeHabitStats, dateString, maxCurrentStreak, statsForHabit, versionForDate } from '../services/habits';
import { zonedDateTimeToUtc } from '../lib/time';

export const habitsRouter = Router();
habitsRouter.use(requireAuth);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateParam(value: unknown): string | undefined {
  const text = firstParam(value);
  return text && DATE_RE.test(text) ? text : undefined;
}

async function todayForUser(userId: string) {
  const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
  return { today: todayInTimezone(profile.timezone), timezone: profile.timezone };
}

async function habitPayload(userId: string, habitId: string, date: string, today: string) {
  const habit = await prisma.habit.findFirst({
    where: { id: habitId, userId, deletedAt: null },
    include: { versions: { orderBy: { effectiveFrom: 'asc' } }, logs: true },
  });
  if (!habit) return null;
  const info = versionForDate(habit, habit.versions, date);
  const log = habit.logs.find((l) => dateString(l.localDate) === date);
  const scheduled = info.schedule ? (await import('@lifepilot/shared')).isScheduledOn(info.schedule, date, info.anchor) : true;
  const monthAgo = addDays(today, -30) < dateString(habit.scheduleEffectiveFrom) ? dateString(habit.scheduleEffectiveFrom) : addDays(today, -30);
  const stats = computeHabitStats(habit, habit.versions, habit.logs, monthAgo, today, today);
  return {
    ...habit,
    target: Number(habit.target),
    currentTarget: info.target,
    currentUnit: habit.unit,
    scheduleInfo: info,
    selectedDate: date,
    scheduled,
    log: log ? { ...log, value: Number(log.value) } : null,
    completed: Boolean(log && Number(log.value) >= info.target),
    currentStreak: stats.currentStreak,
    bestStreak: stats.bestStreak,
    completionRate: stats.completionRate,
  };
}

// ───────────────────────────── Stats (must be before /habits/:id) ─────────────────────────────

habitsRouter.get(
  '/habits/stats',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const { today } = await todayForUser(userId);
    const to = parseDateParam(req.query.to) ?? today;
    const from = parseDateParam(req.query.from) ?? addDays(to, -29);
    if (from > to) throw badRequest('from must be on or before to.');
    const habitId = firstParam(req.query.habitId);
    if (habitId) {
      const stats = await statsForHabit(userId, habitId, from, to, today);
      if (!stats) throw notFound('Habit');
      return dataResponse(res, { period: { from, to }, ...stats });
    }
    const habits = await prisma.habit.findMany({ where: { userId, deletedAt: null }, orderBy: { createdAt: 'asc' } });
    const perHabit = [];
    let scheduledDays = 0;
    let completedDays = 0;
    for (const habit of habits) {
      const stats = await statsForHabit(userId, habit.id, from, to, today);
      if (stats) {
        perHabit.push({ ...stats, name: habit.name, unit: habit.unit });
        scheduledDays += stats.scheduledDays;
        completedDays += stats.completedDays;
      }
    }
    return dataResponse(res, {
      period: { from, to },
      aggregate: {
        scheduledDays,
        completedDays,
        completionRate: scheduledDays > 0 ? Math.round((completedDays / scheduledDays) * 100) : null,
        hasData: scheduledDays > 0,
      },
      habits: perHabit,
    });
  }),
);

// ───────────────────────────── Habits CRUD ─────────────────────────────

habitsRouter.get(
  '/habits',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const { today } = await todayForUser(userId);
    const date = parseDateParam(req.query.date) ?? today;
    const includeArchived = firstParam(req.query.includeArchived) === 'true';
    const habits = await prisma.habit.findMany({
      where: { userId, deletedAt: null, ...(includeArchived ? {} : { archivedAt: null }) },
      orderBy: [{ archivedAt: 'asc' }, { createdAt: 'asc' }],
    });
    const data = [];
    for (const habit of habits) {
      const payload = await habitPayload(userId, habit.id, date, today);
      if (payload) {
        delete (payload as { logs?: unknown }).logs;
        delete (payload as { versions?: unknown }).versions;
        data.push(payload);
      }
    }
    return res.json(serialize({ data, nextCursor: null }));
  }),
);

habitsRouter.post(
  '/habits',
  asyncHandler(async (req, res) => {
    const body = validate(habitCreateSchema, req.body);
    const userId = req.user!.userId;
    const { today } = await todayForUser(userId);
    const created = await prisma.$transaction(async (tx) => {
      const habit = await tx.habit.create({
        data: {
          userId,
          name: body.name,
          unit: body.unit,
          target: body.target,
          schedule: body.schedule as object,
          scheduleEffectiveFrom: dateOnly(today),
          reminderTime: body.reminderTime ?? null,
        },
      });
      await tx.habitScheduleVersion.create({
        data: { userId, habitId: habit.id, effectiveFrom: dateOnly(today), schedule: body.schedule as object, target: body.target, unit: body.unit },
      });
      return habit;
    });
    await evaluateAchievements(userId, 'habit_created');
    const payload = await habitPayload(userId, created.id, today, today);
    return dataResponse(res, payload, 201);
  }),
);

habitsRouter.get(
  '/habits/:id',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const { today } = await todayForUser(userId);
    const date = parseDateParam(req.query.date) ?? today;
    const payload = await habitPayload(userId, String(req.params.id), date, today);
    if (!payload) throw notFound('Habit');
    const [recentLogs, versions, stats] = await Promise.all([
      prisma.habitLog.findMany({ where: { userId, habitId: payload.id }, orderBy: { localDate: 'desc' }, take: 60 }),
      prisma.habitScheduleVersion.findMany({ where: { userId, habitId: payload.id }, orderBy: { effectiveFrom: 'desc' } }),
      statsForHabit(userId, payload.id, addDays(today, -29), today, today),
    ]);
    delete (payload as { logs?: unknown }).logs;
    delete (payload as { versions?: unknown }).versions;
    return dataResponse(res, {
      ...payload,
      logs: recentLogs.map((l) => ({ ...l, value: Number(l.value) })),
      versions: versions.map((v) => ({ ...v, target: Number(v.target) })),
      stats,
    });
  }),
);

habitsRouter.patch(
  '/habits/:id',
  asyncHandler(async (req, res) => {
    const body = validate(habitUpdateSchema, req.body);
    const userId = req.user!.userId;
    const { today } = await todayForUser(userId);
    const existing = await prisma.habit.findFirst({ where: { id: String(req.params.id), userId, deletedAt: null } });
    if (!existing) throw notFound('Habit');
    assertVersion(existing.version, body.expectedVersion);
    const scheduleChanged = body.schedule !== undefined || body.target !== undefined || body.unit !== undefined;
    const effectiveFrom = body.effectiveFrom && body.effectiveFrom > today ? body.effectiveFrom : today;
    const nextSchedule = body.schedule ?? (existing.schedule as object);
    const nextTarget = body.target ?? Number(existing.target);
    const nextUnit = body.unit ?? existing.unit;

    const updated = await prisma.$transaction(async (tx) => {
      const habit = await tx.habit.update({
        where: { id: existing.id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.unit !== undefined ? { unit: body.unit } : {}),
          ...(body.target !== undefined ? { target: body.target } : {}),
          ...(body.schedule !== undefined ? { schedule: body.schedule as object } : {}),
          ...(body.reminderTime !== undefined ? { reminderTime: body.reminderTime } : {}),
          ...(body.archived !== undefined ? { archivedAt: body.archived ? existing.archivedAt ?? new Date() : null } : {}),
          ...(scheduleChanged ? { scheduleEffectiveFrom: dateOnly(effectiveFrom) } : {}),
          version: { increment: 1 },
        },
      });
      if (scheduleChanged) {
        await tx.habitScheduleVersion.upsert({
          where: { habitId_effectiveFrom: { habitId: existing.id, effectiveFrom: dateOnly(effectiveFrom) } },
          create: { userId, habitId: existing.id, effectiveFrom: dateOnly(effectiveFrom), schedule: nextSchedule as object, target: nextTarget, unit: nextUnit },
          update: { schedule: nextSchedule as object, target: nextTarget, unit: nextUnit, version: { increment: 1 } },
        });
      }
      return habit;
    });
    const payload = await habitPayload(userId, updated.id, today, today);
    return dataResponse(res, payload);
  }),
);

habitsRouter.delete(
  '/habits/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.habit.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Habit');
    await prisma.habit.update({ where: { id: existing.id }, data: { deletedAt: new Date(), archivedAt: existing.archivedAt ?? new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Habit logs ─────────────────────────────

habitsRouter.get(
  '/habit-logs',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const habitId = firstParam(req.query.habitId);
    const from = parseDateParam(req.query.from);
    const to = parseDateParam(req.query.to);
    const page = pageOptions(req.query as Record<string, unknown>);
    if (habitId) {
      const habit = await prisma.habit.findFirst({ where: { id: habitId, userId } });
      if (!habit) throw notFound('Habit');
    }
    const rows = await prisma.habitLog.findMany({
      where: {
        userId,
        ...(habitId ? { habitId } : {}),
        ...(from || to
          ? { localDate: { ...(from ? { gte: dateOnly(from) } : {}), ...(to ? { lte: dateOnly(to) } : {}) } }
          : {}),
      },
      include: { habit: { select: { id: true, name: true, unit: true, target: true } } },
      orderBy: { localDate: 'desc' },
      ...paginationArgs(page),
    });
    return res.json(serialize(paginated(rows, page.limit)));
  }),
);

habitsRouter.put(
  '/habit-logs/:habitId/:date',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const habitId = String(req.params.habitId);
    const date = String(req.params.date);
    if (!DATE_RE.test(date)) throw badRequest('Date must use YYYY-MM-DD.', { date: ['Invalid date'] });
    const body = validate(habitLogSchema, req.body);
    const habit = await prisma.habit.findFirst({ where: { id: habitId, userId, deletedAt: null }, include: { versions: true } });
    if (!habit) throw notFound('Habit');
    const start = dateString(habit.scheduleEffectiveFrom);
    if (date < start) throw badRequest('Cannot log a date before the habit started.', { date: ['Before habit start date'] });
    const info = versionForDate(habit, habit.versions, date);
    const existing = await prisma.habitLog.findUnique({ where: { habitId_localDate: { habitId, localDate: dateOnly(date) } } });
    const sameNote = body.note === undefined || existing?.note === body.note;
    if (existing && Number(existing.value) === body.value && sameNote) {
      return res.status(200).json(
        serialize({
          data: {
            ...existing,
            value: Number(existing.value),
            target: info.target,
            completed: Number(existing.value) >= info.target,
          },
        }),
      );
    }
    const log = await prisma.habitLog.upsert({
      where: { habitId_localDate: { habitId, localDate: dateOnly(date) } },
      create: { userId, habitId, localDate: dateOnly(date), value: body.value, note: body.note ?? null },
      update: { value: body.value, note: body.note !== undefined ? body.note : existing?.note, version: { increment: 1 }, recordedAt: new Date() },
    });
    const { today } = await todayForUser(userId);
    const streak = await maxCurrentStreak(userId, today);
    await evaluateAchievements(userId, 'habit_streak', { value: streak });
    return res.status(existing ? 200 : 201).json(
      serialize({
        data: {
          ...log,
          value: Number(log.value),
          target: info.target,
          completed: Number(log.value) >= info.target,
        },
      }),
    );
  }),
);

habitsRouter.delete(
  '/habit-logs/:habitId/:date',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const habitId = String(req.params.habitId);
    const date = String(req.params.date);
    if (!DATE_RE.test(date)) throw badRequest('Date must use YYYY-MM-DD.', { date: ['Invalid date'] });
    const habit = await prisma.habit.findFirst({ where: { id: habitId, userId } });
    if (!habit) throw notFound('Habit');
    await prisma.habitLog.deleteMany({ where: { habitId, userId, localDate: dateOnly(date) } });
    return res.status(204).send();
  }),
);

export { zonedDateTimeToUtc };
