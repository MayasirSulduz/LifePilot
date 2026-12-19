import { Router } from 'express';
import { addDays, dayOfWeek, isScheduledOn, monthKeyFromDate } from '@lifepilot/shared';
import { prisma } from '../lib/prisma';
import { asyncHandler, badRequest, dataResponse, dateOnly, firstParam, monthRange } from '../lib/http';
import { requireAuth } from '../lib/auth';
import { computeHabitStats, dateString, versionForDate } from '../services/habits';
import { localDateInTimezone, zonedDateTimeToUtc } from '../lib/time';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function dayBounds(date: string, timezone: string) {
  const start = zonedDateTimeToUtc(date, '00:00', timezone);
  const end = zonedDateTimeToUtc(addDays(date, 1), '00:00', timezone);
  return { start, end };
}

function taskDate(task: { dueOn: Date | null; dueAt: Date | null }, timezone: string): string | null {
  if (task.dueOn) return task.dueOn.toISOString().slice(0, 10);
  if (task.dueAt) return localDateInTimezone(task.dueAt, timezone);
  return null;
}

function priorityRank(priority: string): number {
  return { urgent: 0, high: 1, medium: 2, low: 3 }[priority] ?? 4;
}

export async function buildDashboard(userId: string, requestedDate?: string) {
  const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
  const timezone = profile.timezone;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const date = requestedDate && DATE_RE.test(requestedDate) ? requestedDate : today;
  const month = monthKeyFromDate(date);
  const { start: monthStart, endExclusive: monthEnd } = monthRange(month);
  const { start: dayStart, end: dayEnd } = dayBounds(date, timezone);
  const weekOffset = (dayOfWeek(date) + 6) % 7; // Monday start
  const weekStart = addDays(date, -weekOffset);
  const weekEnd = addDays(weekStart, 6);
  const weekStartBounds = dayBounds(weekStart, timezone);
  const weekEndBounds = dayBounds(weekEnd, timezone);

  const [tasks, habits, habitLogs, habitVersions, txGroups, budgets, catGroups, notificationsCount, achievements, reminders, goals, recentAchievement, weekTasks] = await Promise.all([
    prisma.task.findMany({
      where: { userId, deletedAt: null, status: { in: ['open', 'completed'] } },
      include: { subtasks: true },
      orderBy: [{ dueOn: 'asc' }, { dueAt: 'asc' }, { createdAt: 'desc' }],
    }),
    prisma.habit.findMany({ where: { userId, deletedAt: null, archivedAt: null }, orderBy: { createdAt: 'asc' } }),
    prisma.habitLog.findMany({ where: { userId, localDate: { gte: dateOnly(addDays(date, -60)), lte: dateOnly(date) } } }),
    prisma.habitScheduleVersion.findMany({ where: { userId }, orderBy: { effectiveFrom: 'asc' } }),
    prisma.transaction.groupBy({ by: ['type'], where: { userId, deletedAt: null, occurredOn: { gte: monthStart, lt: monthEnd } }, _sum: { amount: true } }),
    prisma.budget.findMany({ where: { userId, month: monthStart } }),
    prisma.transaction.groupBy({ by: ['categoryId'], where: { userId, deletedAt: null, type: 'expense', occurredOn: { gte: monthStart, lt: monthEnd } }, _sum: { amount: true } }),
    prisma.notification.count({ where: { userId, readAt: null } }),
    prisma.achievement.count({ where: { userId } }),
    prisma.reminder.findMany({ where: { userId, deletedAt: null, enabled: true, scheduledAt: { gte: new Date() } }, orderBy: { scheduledAt: 'asc' }, take: 5 }),
    prisma.goal.findMany({ where: { userId, deletedAt: null, status: 'active' }, include: { logs: { where: { deletedAt: null } } }, orderBy: { createdAt: 'desc' } }),
    prisma.achievement.findFirst({ where: { userId, celebratedAt: null }, include: { badge: true }, orderBy: { earnedAt: 'desc' } }),
    prisma.task.findMany({
      where: {
        userId,
        deletedAt: null,
        status: { not: 'archived' },
        OR: [
          { dueOn: { gte: dateOnly(weekStart), lte: dateOnly(weekEnd) } },
          { dueAt: { gte: weekStartBounds.start, lt: weekEndBounds.end } },
        ],
      },
    }),
  ]);

  const todayTasks = tasks.filter((t) => {
    const d = taskDate(t, timezone);
    return d === date && t.status === 'open';
  });
  const overdue = tasks.filter((t) => {
    const d = taskDate(t, timezone);
    return d !== null && d < date && t.status === 'open';
  });
  const upcoming = tasks.filter((t) => {
    const d = taskDate(t, timezone);
    return d !== null && d > date && t.status === 'open';
  });
  const priorityTasks = [...overdue, ...todayTasks].sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority)).slice(0, 5);
  const completedToday = tasks.filter((t) => t.status === 'completed' && t.completedAt && t.completedAt >= dayStart && t.completedAt < dayEnd).length;
  const doneTask = priorityTasks.find((t) => t.status === 'completed');
  void doneTask;
  const dailyMission = priorityTasks[0]
    ? { taskId: priorityTasks[0].id, title: priorityTasks[0].title, priority: priorityTasks[0].priority, due: taskDate(priorityTasks[0], timezone) }
    : null;

  const logMap = new Map<string, Map<string, number>>();
  for (const log of habitLogs) {
    const key = dateString(log.localDate);
    if (!logMap.has(key)) logMap.set(key, new Map());
    logMap.get(key)!.set(log.habitId, Number(log.value));
  }
  const versionsByHabit = new Map<string, typeof habitVersions>();
  for (const v of habitVersions) {
    const list = versionsByHabit.get(v.habitId) ?? [];
    list.push(v);
    versionsByHabit.set(v.habitId, list);
  }
  const habitCards = habits.map((habit) => {
    const versions = versionsByHabit.get(habit.id) ?? [];
    const info = versionForDate(habit, versions, date);
    const scheduled = isScheduledOn(info.schedule, date, info.anchor);
    const value = logMap.get(date)?.get(habit.id);
    const logs = habitLogs.filter((l) => l.habitId === habit.id);
    const stats = computeHabitStats(habit, versions, logs, addDays(date, -60), date, today);
    return {
      id: habit.id,
      name: habit.name,
      unit: habit.unit,
      target: info.target,
      currentTarget: info.target,
      value: value ?? 0,
      scheduled,
      completed: value !== undefined && value >= info.target,
      currentStreak: stats.currentStreak,
      bestStreak: stats.bestStreak,
      reminderTime: habit.reminderTime,
    };
  });
  const habitsScheduled = habitCards.filter((h) => h.scheduled).length;
  const habitsCompleted = habitCards.filter((h) => h.scheduled && h.completed).length;

  const income = Number(txGroups.find((g) => g.type === 'income')?._sum.amount ?? 0);
  const expenses = Number(txGroups.find((g) => g.type === 'expense')?._sum.amount ?? 0);
  const spendByCategory = new Map(catGroups.map((g) => [g.categoryId, Number(g._sum.amount ?? 0)]));
  const budgetTotal = budgets.reduce((sum, b) => sum + Number(b.limitAmount), 0);
  const budgetSpent = budgets.reduce((sum, b) => sum + (spendByCategory.get(b.categoryId) ?? 0), 0);
  const topBudgetAlerts = budgets
    .map((b) => {
      const spent = spendByCategory.get(b.categoryId) ?? 0;
      const limit = Number(b.limitAmount);
      return { categoryId: b.categoryId, limit, spent, remaining: Math.round((limit - spent) * 100) / 100, overspent: spent > limit };
    })
    .sort((a, b) => (a.remaining / (a.limit || 1)) - (b.remaining / (b.limit || 1)))
    .slice(0, 3);

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(weekStart, i);
    const dayTaskCount = weekTasks.filter((t) => taskDate(t, timezone) === day && t.status === 'open').length;
    const dayCompleted = weekTasks.filter((t) => taskDate(t, timezone) === day && t.status === 'completed').length;
    const scheduledHabits = habitCards.filter((h) => isScheduledOn(versionForDate(habits.find((x) => x.id === h.id)!, versionsByHabit.get(h.id) ?? [], day).schedule, day, versionForDate(habits.find((x) => x.id === h.id)!, versionsByHabit.get(h.id) ?? [], day).anchor)).length;
    return {
      date: day,
      isSelected: day === date,
      isToday: day === today,
      openTasks: dayTaskCount,
      completedTasks: dayCompleted,
      habitsScheduled: scheduledHabits,
      habitsCompleted: day === date ? habitsCompleted : 0,
    };
  });

  return {
    date,
    today,
    timezone,
    greetingName: profile.displayName,
    dailyMission,
    tasks: {
      today: todayTasks.length,
      overdue: overdue.length,
      upcoming: upcoming.length,
      completedToday,
      priorities: priorityTasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueOn: taskDate(t, timezone),
        dueAt: t.dueAt,
        subtaskCount: t.subtasks.length,
        subtasksDone: t.subtasks.filter((s) => s.completed).length,
      })),
    },
    habits: { items: habitCards, scheduled: habitsScheduled, completed: habitsCompleted },
    finance: {
      month,
      income: Math.round(income * 100) / 100,
      expenses: Math.round(expenses * 100) / 100,
      balance: Math.round((income - expenses) * 100) / 100,
      budgetTotal: Math.round(budgetTotal * 100) / 100,
      budgetSpent: Math.round(budgetSpent * 100) / 100,
      budgetAlerts: topBudgetAlerts,
    },
    goals: goals.slice(0, 3).map((g) => {
      const current = g.logs.reduce((sum, l) => sum + Number(l.delta), 0);
      const target = Number(g.target);
      return { id: g.id, title: g.title, current: Math.round(current * 100) / 100, target, unit: g.unit, progressPercent: target > 0 ? Math.max(0, Math.round((current / target) * 100)) : 0 };
    }),
    reminders: reminders.map((r) => ({ id: r.id, title: r.title, scheduledAt: r.scheduledAt })),
    week: weekDays,
    unreadNotifications: notificationsCount,
    achievementsEarned: achievements,
    pendingCelebration: recentAchievement ?? null,
  };
}

dashboardRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const date = firstParam(req.query.date);
    if (date && !DATE_RE.test(date)) throw badRequest('date must use YYYY-MM-DD.');
    return dataResponse(res, await buildDashboard(req.user!.userId, date));
  }),
);

dashboardRouter.get(
  '/dashboard/briefing',
  asyncHandler(async (req, res) => {
    const date = firstParam(req.query.date);
    if (date && !DATE_RE.test(date)) throw badRequest('date must use YYYY-MM-DD.');
    const dashboard = await buildDashboard(req.user!.userId, date);
    const overdue = dashboard.tasks.overdue;
    const scheduledHabits = dashboard.habits.scheduled;
    const completedHabits = dashboard.habits.completed;
    const budgetLine =
      dashboard.finance.budgetTotal > 0
        ? `You have spent ₹${dashboard.finance.budgetSpent.toFixed(2)} of your ₹${dashboard.finance.budgetTotal.toFixed(2)} monthly budget.`
        : 'No monthly budgets are set yet.';
    const summary = [
      overdue > 0 ? `${overdue} task${overdue === 1 ? ' is' : 's are'} overdue.` : 'Nothing is overdue — nice work.',
      `${dashboard.tasks.today} task${dashboard.tasks.today === 1 ? '' : 's'} due today, ${dashboard.tasks.completedToday} completed.`,
      `${completedHabits} of ${scheduledHabits} habits done today.`,
      budgetLine,
      `Balance this month: ₹${dashboard.finance.balance.toFixed(2)}.`,
    ].join(' ');
    return dataResponse(res, {
      date: dashboard.date,
      greetingName: dashboard.greetingName,
      summary,
      schedule: dashboard.reminders,
      overdueTasks: dashboard.tasks.priorities.filter((t) => t.dueOn !== null && t.dueOn < dashboard.date),
      priorities: dashboard.tasks.priorities,
      habits: dashboard.habits,
      finance: dashboard.finance,
      goals: dashboard.goals,
    });
  }),
);

dashboardRouter.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = firstParam(req.query.q)?.trim() ?? '';
    if (q.length === 0) return dataResponse(res, { query: q, groups: [] });
    if (q.length > 100) throw badRequest('Search query is too long.');
    const userId = req.user!.userId;
    const take = 5;
    const contains = { contains: q, mode: 'insensitive' as const };
    const [tasks, notes, bookmarks, snippets, goals, habits, transactions, learning, roadmap] = await Promise.all([
      prisma.task.findMany({ where: { userId, deletedAt: null, OR: [{ title: contains }, { description: contains }] }, take, orderBy: { updatedAt: 'desc' } }),
      prisma.note.findMany({ where: { userId, deletedAt: null, OR: [{ title: contains }, { body: contains }, { tags: { has: q.toLowerCase() } }] }, take, orderBy: { updatedAt: 'desc' } }),
      prisma.bookmark.findMany({ where: { userId, deletedAt: null, OR: [{ title: contains }, { url: contains }, { tags: { has: q.toLowerCase() } }] }, take, orderBy: { createdAt: 'desc' } }),
      prisma.snippet.findMany({ where: { userId, deletedAt: null, OR: [{ title: contains }, { code: contains }, { language: contains }, { tags: { has: q.toLowerCase() } }] }, take, orderBy: { updatedAt: 'desc' } }),
      prisma.goal.findMany({ where: { userId, deletedAt: null, OR: [{ title: contains }, { description: contains }] }, take, orderBy: { updatedAt: 'desc' } }),
      prisma.habit.findMany({ where: { userId, deletedAt: null, name: contains }, take, orderBy: { createdAt: 'desc' } }),
      prisma.transaction.findMany({ where: { userId, deletedAt: null, OR: [{ note: contains }, { category: { name: contains } }] }, include: { category: true }, take, orderBy: { occurredOn: 'desc' } }),
      prisma.learningLog.findMany({ where: { userId, deletedAt: null, OR: [{ notes: contains }, { skill: { name: contains } }] }, include: { skill: true }, take, orderBy: { occurredOn: 'desc' } }),
      prisma.roadmapItem.findMany({ where: { userId, deletedAt: null, OR: [{ title: contains }, { description: contains }] }, include: { skill: true }, take, orderBy: { position: 'asc' } }),
    ]);
    const groups = [
      { type: 'tasks', label: 'Tasks', items: tasks.map((t) => ({ id: t.id, title: t.title, subtitle: t.status === 'completed' ? 'Completed' : t.dueOn ? `Due ${t.dueOn.toISOString().slice(0, 10)}` : 'Open task', href: `/tasks/${t.id}` })) },
      { type: 'notes', label: 'Notes', items: notes.map((n) => ({ id: n.id, title: n.title, subtitle: n.tags.join(', ') || n.body.slice(0, 60), href: `/notes/editor/${n.id}` })) },
      { type: 'bookmarks', label: 'Bookmarks', items: bookmarks.map((b) => ({ id: b.id, title: b.title, subtitle: b.url, href: '/bookmarks' })) },
      { type: 'snippets', label: 'Snippets', items: snippets.map((s) => ({ id: s.id, title: s.title, subtitle: s.language, href: '/snippets' })) },
      { type: 'goals', label: 'Goals', items: goals.map((g) => ({ id: g.id, title: g.title, subtitle: g.status, href: `/goals/${g.id}` })) },
      { type: 'habits', label: 'Habits', items: habits.map((h) => ({ id: h.id, title: h.name, subtitle: 'Habit', href: `/habits/${h.id}` })) },
      { type: 'transactions', label: 'Transactions', items: transactions.map((t) => ({ id: t.id, title: t.note || t.category.name, subtitle: `${t.type === 'expense' ? '-' : '+'}₹${Number(t.amount).toFixed(2)} · ${t.occurredOn.toISOString().slice(0, 10)}`, href: `/transactions/${t.id}` })) },
      { type: 'learning', label: 'Learning logs', items: learning.map((l) => ({ id: l.id, title: l.skill?.name ?? 'Learning session', subtitle: `${l.minutes} min · ${l.notes ?? ''}`, href: '/learning/progress' })) },
      { type: 'roadmap', label: 'Roadmap', items: roadmap.map((r) => ({ id: r.id, title: r.title, subtitle: `${r.status}${r.skill ? ` · ${r.skill.name}` : ''}`, href: '/roadmap' })) },
    ].filter((g) => g.items.length > 0);
    // Vault documents are intentionally not searched here: searching must not bypass the vault lock.
    return dataResponse(res, { query: q, groups });
  }),
);
