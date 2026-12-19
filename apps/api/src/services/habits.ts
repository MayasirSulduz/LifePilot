import { addDays, isScheduledOn, type Recurrence } from '@lifepilot/shared';
import { prisma } from '../lib/prisma';

export interface HabitLike {
  id: string;
  schedule: unknown;
  scheduleEffectiveFrom: Date;
  target: unknown;
}

export interface HabitVersionLike {
  effectiveFrom: Date;
  schedule: unknown;
  target: unknown;
}

export interface HabitLogLike {
  localDate: Date;
  value: unknown;
}

export function dateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function versionForDate(
  habit: HabitLike,
  versions: HabitVersionLike[],
  date: string,
): { schedule: Recurrence; target: number; anchor: string } {
  const applicable = versions
    .filter((v) => dateString(v.effectiveFrom) <= date)
    .sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime());
  if (applicable.length > 0) {
    const v = applicable[applicable.length - 1]!;
    return { schedule: v.schedule as Recurrence, target: Number(v.target), anchor: dateString(v.effectiveFrom) };
  }
  return {
    schedule: habit.schedule as Recurrence,
    target: Number(habit.target),
    anchor: dateString(habit.scheduleEffectiveFrom),
  };
}

export function computeHabitStats(
  habit: HabitLike,
  versions: HabitVersionLike[],
  logs: HabitLogLike[],
  from: string,
  to: string,
  today: string,
) {
  const logMap = new Map(logs.map((l) => [dateString(l.localDate), Number(l.value)]));
  const start = dateString(habit.scheduleEffectiveFrom);
  const effectiveFrom = from < start ? start : from;
  const effectiveTo = to > today ? today : to;

  let scheduledDays = 0;
  let completedDays = 0;
  let bestStreak = 0;
  let running = 0;
  let cursor = effectiveFrom;
  let guard = 0;
  while (cursor <= effectiveTo && guard < 3660) {
    guard += 1;
    const info = versionForDate(habit, versions, cursor);
    const scheduled = isScheduledOn(info.schedule, cursor, info.anchor);
    if (scheduled) {
      scheduledDays += 1;
      const value = logMap.get(cursor);
      if (value !== undefined && value >= info.target) {
        completedDays += 1;
        running += 1;
        if (running > bestStreak) bestStreak = running;
      } else {
        running = 0;
      }
    }
    cursor = addDays(cursor, 1);
  }

  // Current streak counts back from today, ignoring unscheduled days and allowing today to remain open.
  let currentStreak = 0;
  let back = today;
  let backGuard = 0;
  while (back >= start && backGuard < 3660) {
    backGuard += 1;
    const info = versionForDate(habit, versions, back);
    if (isScheduledOn(info.schedule, back, info.anchor)) {
      const value = logMap.get(back);
      if (value !== undefined && value >= info.target) {
        currentStreak += 1;
      } else if (back !== today) {
        break;
      }
    }
    back = addDays(back, -1);
  }

  return {
    habitId: habit.id,
    from: effectiveFrom,
    to: effectiveTo,
    scheduledDays,
    completedDays,
    completionRate: scheduledDays > 0 ? Math.round((completedDays / scheduledDays) * 100) : null,
    currentStreak,
    bestStreak,
    hasData: scheduledDays > 0,
  };
}

export async function statsForHabit(userId: string, habitId: string, from: string, to: string, today: string) {
  const habit = await prisma.habit.findFirst({ where: { id: habitId, userId, deletedAt: null } });
  if (!habit) return null;
  const [versions, logs] = await Promise.all([
    prisma.habitScheduleVersion.findMany({ where: { userId, habitId }, orderBy: { effectiveFrom: 'asc' } }),
    prisma.habitLog.findMany({ where: { userId, habitId, localDate: { lte: new Date(`${today}T00:00:00.000Z`) } } }),
  ]);
  return computeHabitStats(habit, versions, logs, from, to, today);
}

export async function maxCurrentStreak(userId: string, today: string): Promise<number> {
  const habits = await prisma.habit.findMany({ where: { userId, deletedAt: null } });
  let max = 0;
  for (const habit of habits) {
    const [versions, logs] = await Promise.all([
      prisma.habitScheduleVersion.findMany({ where: { userId, habitId: habit.id }, orderBy: { effectiveFrom: 'asc' } }),
      prisma.habitLog.findMany({ where: { userId, habitId: habit.id, localDate: { lte: new Date(`${today}T00:00:00.000Z`) } } }),
    ]);
    const start = dateString(habit.scheduleEffectiveFrom);
    const stats = computeHabitStats(habit, versions, logs, start, today, today);
    if (stats.currentStreak > max) max = stats.currentStreak;
  }
  return max;
}
