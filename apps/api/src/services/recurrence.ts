import { addDays, isScheduledOn, todayInTimezone, type Recurrence } from '@lifepilot/shared';
import { prisma } from '../lib/prisma';

/**
 * Materializes the next 14 days of recurring task occurrences.
 * Each series has a stable seriesId and one row per local occurrence date.
 */
export async function materializeRecurringTasks(userId: string, horizonDays = 14) {
  const profile = await prisma.profile.findUnique({ where: { userId } });
  const timezone = profile?.timezone ?? 'Asia/Kolkata';
  const today = todayInTimezone(timezone);
  const templates = await prisma.task.findMany({
    where: { userId, recurrence: { not: null as never }, deletedAt: null, seriesId: { not: null } },
    orderBy: { occurrenceOn: 'asc' },
  });
  const series = new Map<string, typeof templates>();
  for (const task of templates) {
    if (!task.seriesId || !task.occurrenceOn) continue;
    const list = series.get(task.seriesId) ?? [];
    list.push(task);
    series.set(task.seriesId, list);
  }

  for (const [, rows] of series) {
    const first = rows[0];
    if (!first?.occurrenceOn || !first.seriesId) continue;
    const recurrence = first.recurrence as Recurrence | null;
    if (!recurrence) continue;
    const anchor = first.occurrenceOn.toISOString().slice(0, 10);
    const existingDates = new Set(rows.map((r) => r.occurrenceOn?.toISOString().slice(0, 10)));
    for (let i = 0; i <= horizonDays; i += 1) {
      const date = addDays(today, i);
      if (date < anchor) continue;
      if (existingDates.has(date)) continue;
      if (!isScheduledOn(recurrence, date, anchor)) continue;
      let dueAt: Date | null = null;
      if (first.dueAt) {
        const time = first.dueAt.toISOString().slice(11);
        dueAt = new Date(`${date}T${time}`);
      }
      try {
        await prisma.task.create({
          data: {
            userId,
            title: first.title,
            description: first.description,
            dueAt,
            dueOn: first.dueOn ? new Date(`${date}T00:00:00.000Z`) : null,
            priority: first.priority,
            status: 'open',
            recurrence: recurrence as object,
            seriesId: first.seriesId,
            occurrenceOn: new Date(`${date}T00:00:00.000Z`),
          },
        });
      } catch {
        // unique (user, series, occurrence) — another request created it
      }
    }
  }
}

/**
 * Returns the next due date for a linked reminder creation if desired.
 */
export function nextReminderFromRecurrence(scheduledAt: Date, recurrence: Recurrence | null | undefined): Date | null {
  if (!recurrence) return null;
  const date = scheduledAt.toISOString().slice(0, 10);
  for (let i = 1; i <= 400; i += 1) {
    const candidate = addDays(date, i);
    if (recurrence.endDate && candidate > recurrence.endDate) return null;
    if (isScheduledOn(recurrence, candidate, date)) {
      const time = scheduledAt.toISOString().slice(11);
      return new Date(`${candidate}T${time}`);
    }
  }
  return null;
}
