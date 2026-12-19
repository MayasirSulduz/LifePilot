import { randomUUID } from 'node:crypto';
import { addDays, monthKeyFromDate, todayInTimezone } from '@lifepilot/shared';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { dateOnly, monthRange, normalizeName } from '../lib/http';
import { maxCurrentStreak } from './habits';
import { zonedDateTimeToUtc } from '../lib/time';

export const AI_SCOPES = ['tasks', 'habits', 'finance', 'goals', 'learning', 'notes', 'reminders'] as const;
export type AiScope = (typeof AI_SCOPES)[number];

export interface AiActionPayload {
  title?: string;
  description?: string;
  priority?: string;
  dueOn?: string;
  taskId?: string;
  type?: 'income' | 'expense';
  amount?: number;
  categoryId?: string;
  categoryName?: string;
  note?: string;
  habitId?: string;
  date?: string;
  value?: number;
  scheduledAt?: string;
  timezone?: string;
}

export interface ProposedAction {
  actionType: string;
  payload: AiActionPayload;
}

export interface AiSource {
  module: string;
  id: string;
  label: string;
}

export interface AiReply {
  reply: string;
  sources: AiSource[];
  proposedActions: ProposedAction[];
  tokensUsed?: number;
}

export const AI_WRITE_ALLOWLIST = new Set([
  'create_task',
  'complete_task',
  'reopen_task',
  'create_transaction',
  'log_habit',
  'create_reminder',
]);

interface ContextResult {
  text: string;
  sources: AiSource[];
  data: Record<string, unknown>;
}

/**
 * Builds a scoped context for AI. The vault is deliberately never queried here.
 */
export async function buildAiContext(userId: string, scopes: AiScope[], timezone: string): Promise<ContextResult> {
  const today = todayInTimezone(timezone);
  const lines: string[] = [`Today is ${today}. Timezone: ${timezone}. Currency: INR.`];
  const sources: AiSource[] = [];
  const data: Record<string, unknown> = { today, timezone };
  const allowed = new Set(scopes.filter((s) => (AI_SCOPES as readonly string[]).includes(s) && s !== ('vault' as string)));

  if (allowed.has('tasks')) {
    const tasks = await prisma.task.findMany({
      where: { userId, deletedAt: null, status: { in: ['open', 'completed'] } },
      orderBy: [{ status: 'asc' }, { dueOn: 'asc' }],
      take: 30,
    });
    data.tasks = tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, dueOn: t.dueOn?.toISOString().slice(0, 10) ?? null, dueAt: t.dueAt?.toISOString() ?? null }));
    lines.push(`TASKS (${tasks.filter((t) => t.status === 'open').length} open):`);
    for (const t of tasks.slice(0, 15)) lines.push(`- [${t.status}] ${t.title} (id:${t.id})${t.dueOn ? ` due ${t.dueOn.toISOString().slice(0, 10)}` : ''} priority ${t.priority}`);
    tasks.slice(0, 15).forEach((t) => sources.push({ module: 'tasks', id: t.id, label: t.title }));
  }

  if (allowed.has('finance')) {
    const month = monthKeyFromDate(today);
    const { start, endExclusive } = monthRange(month);
    const [groups, budgets, categories] = await Promise.all([
      prisma.transaction.groupBy({ by: ['type'], where: { userId, deletedAt: null, occurredOn: { gte: start, lt: endExclusive } }, _sum: { amount: true } }),
      prisma.budget.findMany({ where: { userId, month: start }, include: { category: true } }),
      prisma.category.findMany({ where: { userId, archivedAt: null }, select: { id: true, name: true, type: true } }),
    ]);
    const income = Number(groups.find((g) => g.type === 'income')?._sum.amount ?? 0);
    const expenses = Number(groups.find((g) => g.type === 'expense')?._sum.amount ?? 0);
    data.finance = { month, income, expenses, balance: Math.round((income - expenses) * 100) / 100, categories };
    lines.push(`FINANCE (${month}): income ${income.toFixed(2)} INR, expenses ${expenses.toFixed(2)} INR, balance ${(income - expenses).toFixed(2)} INR.`);
    for (const b of budgets) lines.push(`- Budget ${b.category.name}: limit ${Number(b.limitAmount).toFixed(2)}`);
    if (categories.length) lines.push(`Expense categories: ${categories.filter((c) => c.type === 'expense').map((c) => `${c.name} (id:${c.id})`).join(', ')}`);
  }

  if (allowed.has('habits')) {
    const habits = await prisma.habit.findMany({ where: { userId, deletedAt: null, archivedAt: null }, include: { logs: { where: { localDate: { gte: dateOnly(addDays(today, -14)) } } } }, take: 20 });
    data.habits = habits.map((h) => ({ id: h.id, name: h.name, unit: h.unit, target: Number(h.target), recentLogs: h.logs.length }));
    lines.push(`HABITS (${habits.length} active):`);
    for (const h of habits) lines.push(`- ${h.name} (id:${h.id}) target ${Number(h.target)} ${h.unit}, ${h.logs.length} logs in last 14 days`);
    habits.forEach((h) => sources.push({ module: 'habits', id: h.id, label: h.name }));
  }

  if (allowed.has('goals')) {
    const goals = await prisma.goal.findMany({ where: { userId, deletedAt: null, status: { not: 'archived' } }, include: { logs: { where: { deletedAt: null } }, milestones: true }, take: 20 });
    data.goals = goals.map((g) => ({ id: g.id, title: g.title, target: Number(g.target), unit: g.unit, current: g.logs.reduce((s, l) => s + Number(l.delta), 0), milestones: g.milestones.length }));
    lines.push(`GOALS (${goals.length}):`);
    for (const g of goals) lines.push(`- ${g.title} (id:${g.id}): ${g.logs.reduce((s, l) => s + Number(l.delta), 0)} / ${Number(g.target)} ${g.unit}`);
    goals.forEach((g) => sources.push({ module: 'goals', id: g.id, label: g.title }));
  }

  if (allowed.has('learning')) {
    const logs = await prisma.learningLog.findMany({ where: { userId, deletedAt: null }, include: { skill: true }, orderBy: { occurredOn: 'desc' }, take: 20 });
    const minutesWeek = await prisma.learningLog.aggregate({ where: { userId, deletedAt: null, occurredOn: { gte: dateOnly(addDays(today, -6)) } }, _sum: { minutes: true } });
    const topics = await prisma.roadmapItem.findMany({ where: { userId, deletedAt: null }, take: 20, select: { id: true, title: true, status: true } });
    data.learning = { minutesWeek: minutesWeek._sum.minutes ?? 0, topics, recentLogs: logs.length };
    lines.push(`LEARNING: ${minutesWeek._sum.minutes ?? 0} minutes in the last 7 days; topics: ${topics.map((t) => `${t.title} [${t.status}]`).join(', ') || 'none'}.`);
  }

  if (allowed.has('notes')) {
    const notes = await prisma.note.findMany({ where: { userId, deletedAt: null }, orderBy: { updatedAt: 'desc' }, take: 15, select: { id: true, title: true, body: true, tags: true } });
    data.notes = notes.map((n) => ({ id: n.id, title: n.title, excerpt: n.body.slice(0, 300), tags: n.tags }));
    lines.push(`NOTES (${notes.length} recent; excerpts only):`);
    for (const n of notes) lines.push(`- ${n.title} (id:${n.id}) [${n.tags.join(', ')}]: ${n.body.replace(/\s+/g, ' ').slice(0, 140)}`);
    notes.forEach((n) => sources.push({ module: 'notes', id: n.id, label: n.title }));
  }

  if (allowed.has('reminders')) {
    const reminders = await prisma.reminder.findMany({ where: { userId, deletedAt: null, enabled: true, scheduledAt: { gte: new Date() } }, orderBy: { scheduledAt: 'asc' }, take: 15 });
    data.reminders = reminders.map((r) => ({ id: r.id, title: r.title, scheduledAt: r.scheduledAt.toISOString() }));
    lines.push(`UPCOMING REMINDERS: ${reminders.map((r) => `${r.title} at ${r.scheduledAt.toISOString()}`).join('; ') || 'none'}`);
    reminders.forEach((r) => sources.push({ module: 'reminders', id: r.id, label: r.title }));
  }

  // Explicitly never include vault data, object keys, or downloads in prompts.
  return { text: lines.join('\n'), sources, data };
}

async function callOpenAi(system: string, userMessage: string): Promise<{ reply: string; sources: AiSource[]; proposedActions: ProposedAction[]; tokensUsed: number }> {
  const instructions = `You are LifePilot's private assistant. Use ONLY the provided context. Never claim to access vault documents. Never invent numbers. Reply as JSON only with shape {"reply": string, "sources": [{"module":string,"id":string,"label":string}], "proposedActions": [{"actionType": "create_task"|"complete_task"|"reopen_task"|"create_transaction"|"log_habit"|"create_reminder", "payload": object}]}. Only propose actions when the user clearly asks to change something. Use ids from context. For create_transaction include type, amount, categoryId. For log_habit include habitId, value. For create_reminder include title and scheduledAt ISO datetime. Keep answers warm, concise and practical. This app is not a medical, legal or financial adviser.`;
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.openaiApiKey}` },
    body: JSON.stringify({
      model: env.openaiModel,
      temperature: 0.4,
      max_tokens: 600,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: `${instructions}\n\nCONTEXT (owned records only, vault excluded):\n${system}` },
        { role: 'user', content: userMessage },
      ],
    }),
  });
  if (!response.ok) throw new Error(`OpenAI request failed (${response.status})`);
  const json = (await response.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: { total_tokens?: number } };
  const content = json.choices?.[0]?.message?.content ?? '{}';
  const parsed = JSON.parse(content) as { reply?: unknown; sources?: unknown; proposedActions?: unknown };
  const reply = typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : 'I could not compose a response.';
  const sources = Array.isArray(parsed.sources)
    ? parsed.sources.filter((s): s is AiSource => Boolean(s) && typeof s === 'object' && typeof (s as AiSource).module === 'string' && typeof (s as AiSource).id === 'string').slice(0, 10)
    : [];
  const actions = Array.isArray(parsed.proposedActions)
    ? parsed.proposedActions
        .filter((a): a is ProposedAction => Boolean(a) && typeof a === 'object' && typeof (a as ProposedAction).actionType === 'string' && AI_WRITE_ALLOWLIST.has((a as ProposedAction).actionType))
        .slice(0, 3)
        .map((a) => ({ actionType: a.actionType, payload: (a.payload && typeof a.payload === 'object' ? a.payload : {}) as AiActionPayload }))
    : [];
  return { reply, sources, proposedActions: actions, tokensUsed: json.usage?.total_tokens ?? 0 };
}

function money(value: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);
}

/** Deterministic local fallback used when no OpenAI key is configured (and for tests). */
export async function localAssistantReply(
  userId: string,
  message: string,
  context: ContextResult,
  timezone: string,
): Promise<AiReply> {
  const today = (context.data.today as string) ?? todayInTimezone(timezone);
  const text = message.trim();
  const lower = text.toLowerCase();
  const actions: ProposedAction[] = [];
  const data = context.data as {
    tasks?: Array<{ id: string; title: string; status: string }>;
    finance?: { income: number; expenses: number; balance: number; month: string; categories: Array<{ id: string; name: string; type: string }> };
    habits?: Array<{ id: string; name: string; target: number; unit: string }>;
    goals?: Array<{ id: string; title: string; current: number; target: number; unit: string }>;
    learning?: { minutesWeek: number; topics: Array<{ title: string; status: string }> };
    notes?: Array<{ id: string; title: string }>;
  };

  const taskMatch = text.match(/\b(?:add|create)\s+(?:a\s+)?task\s+(?:to\s+)?(.+)/i);
  if (taskMatch?.[1]) {
    const title = taskMatch[1].replace(/\s+(?:(?:for|by)\s+)?(today|tomorrow)\b.*$/i, '').trim().slice(0, 200);
    const dueOn = /tomorrow/i.test(text) ? addDays(today, 1) : today;
    actions.push({ actionType: 'create_task', payload: { title: title || 'New task', dueOn, priority: 'medium' } });
    return { reply: `I can add the task “${title}” for ${dueOn}. Confirm below and I’ll save it.`, sources: [], proposedActions: actions };
  }

  const completeMatch = text.match(/\b(?:mark|complete|finish)\s+(?:the\s+)?(?:task\s+)?(.+?)(?:\s+as\s+done|\s+complete)?$/i);
  if (completeMatch?.[1] && /task|done|complete|finish/.test(lower)) {
    const needle = completeMatch[1].toLowerCase();
    const task = data.tasks?.find((t) => t.status === 'open' && t.title.toLowerCase().includes(needle));
    if (task) {
      actions.push({ actionType: 'complete_task', payload: { taskId: task.id } });
      return { reply: `Mark “${task.title}” as completed? Confirm below.`, sources: [{ module: 'tasks', id: task.id, label: task.title }], proposedActions: actions };
    }
  }

  const expenseMatch = text.match(/\b(?:spent|paid|expense(?:d)?)\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)\s*(?:on|for)?\s*(.+)/i);
  if (expenseMatch?.[1] && expenseMatch[2] && data.finance) {
    const amount = Number(expenseMatch[1].replace(/,/g, ''));
    if (Number.isFinite(amount) && amount > 0) {
      const categoryName = expenseMatch[2].replace(/[.!?].*$/, '').trim();
      const categories = data.finance.categories.filter((c) => c.type === 'expense');
      const category = categories.find((c) => c.name.toLowerCase().includes(categoryName.toLowerCase()) || categoryName.toLowerCase().includes(c.name.toLowerCase())) ?? categories.find((c) => c.name === 'Other') ?? categories[0];
      actions.push({ actionType: 'create_transaction', payload: { type: 'expense', amount, categoryId: category?.id, categoryName: category?.name, note: categoryName } });
      return { reply: `I can record an expense of ${money(amount)} under ${category?.name ?? 'Other'}. Confirm to save it.`, sources: [], proposedActions: actions };
    }
  }

  const habitMatch = text.match(/\b(?:log|complete|did|done)\s+(?:my\s+)?habit\s+(.+)/i);
  if (habitMatch?.[1] && data.habits) {
    const needle = habitMatch[1].toLowerCase();
    const habit = data.habits.find((h) => h.name.toLowerCase().includes(needle) || needle.includes(h.name.toLowerCase()));
    if (habit) {
      actions.push({ actionType: 'log_habit', payload: { habitId: habit.id, date: today, value: habit.target } });
      return { reply: `Log “${habit.name}” as ${habit.target} ${habit.unit} for today? Confirm below.`, sources: [{ module: 'habits', id: habit.id, label: habit.name }], proposedActions: actions };
    }
  }

  const remindMatch = text.match(/\bremind me\s+(?:to\s+)?(.+)/i);
  if (remindMatch?.[1]) {
    const title = remindMatch[1].replace(/\s+tomorrow.*$/i, '').trim().slice(0, 160);
    const date = /tomorrow/i.test(text) ? addDays(today, 1) : today;
    const scheduledAt = zonedDateTimeToUtc(date, '09:00', timezone).toISOString();
    actions.push({ actionType: 'create_reminder', payload: { title: title || 'Reminder', scheduledAt, timezone } });
    return { reply: `I can set a reminder “${title}” for ${date} at 09:00. Confirm below.`, sources: [], proposedActions: actions };
  }

  if (/task|todo|overdue/.test(lower)) {
    const open = (data.tasks ?? []).filter((t) => t.status === 'open');
    const reply = open.length
      ? `You have ${open.length} open task${open.length === 1 ? '' : 's'}: ${open.slice(0, 5).map((t) => t.title).join(', ')}.`
      : 'You have no open tasks in the shared context.';
    return { reply, sources: context.sources.filter((s) => s.module === 'tasks').slice(0, 5), proposedActions: [] };
  }
  if (/money|spend|expense|budget|balance|finance/.test(lower) && data.finance) {
    return {
      reply: `This month (${data.finance.month}) you received ${money(data.finance.income)} and spent ${money(data.finance.expenses)}. Balance: ${money(data.finance.balance)}.`,
      sources: [],
      proposedActions: [],
    };
  }
  if (/habit|streak/.test(lower) && data.habits) {
    const reply = data.habits.length
      ? `Active habits: ${data.habits.map((h) => `${h.name} (target ${h.target} ${h.unit})`).join(', ')}.`
      : 'You have no active habits yet.';
    return { reply, sources: context.sources.filter((s) => s.module === 'habits'), proposedActions: [] };
  }
  if (/goal/.test(lower) && data.goals) {
    const reply = data.goals.length
      ? data.goals.map((g) => `${g.title}: ${g.current}/${g.target} ${g.unit}`).join(' · ')
      : 'You have no active goals in context yet.';
    return { reply, sources: context.sources.filter((s) => s.module === 'goals'), proposedActions: [] };
  }
  if (/learn|study|skill/.test(lower) && data.learning) {
    return { reply: `You studied ${data.learning.minutesWeek} minutes in the last 7 days. Roadmap: ${data.learning.topics.length ? data.learning.topics.map((t) => `${t.title} (${t.status})`).join(', ') : 'no topics yet'}.`, sources: [], proposedActions: [] };
  }
  return {
    reply:
      'I can help you review the modules you enabled and suggest confirmed actions like “add task Call the bank tomorrow” or “spent 250 on lunch”. Vault documents are never available to me. What would you like to do?',
    sources: [],
    proposedActions: [],
  };
}

export async function generateAiReply(userId: string, message: string, scopes: AiScope[], timezone: string): Promise<AiReply> {
  const context = await buildAiContext(userId, scopes, timezone);
  if (env.openaiApiKey) {
    try {
      const ai = await callOpenAi(context.text, message);
      const allowedSources = ai.sources.filter((s) => context.sources.some((c) => c.id === s.id && c.module === s.module));
      return { ...ai, sources: allowedSources };
    } catch (error) {
      if (!env.aiDevFallback) throw error;
    }
  }
  if (!env.aiDevFallback && !env.openaiApiKey) {
    throw new Error('AI is not configured.');
  }
  return localAssistantReply(userId, message, context, timezone);
}

interface StoredAction {
  id: string;
  userId: string;
  actionType: string;
  payload: unknown;
  status: string;
  expiresAt: Date;
}

export async function executeAiAction(action: StoredAction): Promise<unknown> {
  if (!AI_WRITE_ALLOWLIST.has(action.actionType)) throw new Error('This action type is not allowed.');
  const userId = action.userId;
  const payload = (action.payload && typeof action.payload === 'object' ? action.payload : {}) as AiActionPayload;
  const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
  const today = todayInTimezone(profile.timezone);

  switch (action.actionType) {
    case 'create_task': {
      const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 200) : '';
      if (!title) throw new Error('Task title is required.');
      const priority = ['low', 'medium', 'high', 'urgent'].includes(String(payload.priority)) ? (payload.priority as string) : 'medium';
      const task = await prisma.task.create({
        data: {
          userId,
          title,
          description: typeof payload.description === 'string' ? payload.description.slice(0, 4000) : null,
          dueOn: payload.dueOn && /^\d{4}-\d{2}-\d{2}$/.test(payload.dueOn) ? dateOnly(payload.dueOn) : dateOnly(today),
          priority,
          status: 'open',
        },
      });
      return task;
    }
    case 'complete_task': {
      const task = await prisma.task.findFirst({ where: { id: payload.taskId, userId, deletedAt: null } });
      if (!task) throw new Error('Task not found.');
      const updated = await prisma.task.update({
        where: { id: task.id },
        data: { status: 'completed', completedAt: new Date(), version: { increment: 1 } },
      });
      const { evaluateAchievements } = await import('./achievements');
      await evaluateAchievements(userId, 'task_completed');
      return updated;
    }
    case 'reopen_task': {
      const task = await prisma.task.findFirst({ where: { id: payload.taskId, userId, deletedAt: null } });
      if (!task) throw new Error('Task not found.');
      return prisma.task.update({ where: { id: task.id }, data: { status: 'open', completedAt: null, version: { increment: 1 } } });
    }
    case 'create_transaction': {
      const type = payload.type === 'income' ? 'income' : 'expense';
      const amount = Number(payload.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('A positive amount is required.');
      let category = payload.categoryId ? await prisma.category.findFirst({ where: { id: payload.categoryId, userId, type } }) : null;
      if (!category && payload.categoryName) {
        const normalized = normalizeName(payload.categoryName);
        category = await prisma.category.findFirst({ where: { userId, type, normalizedName: normalized } });
      }
      if (!category) {
        const fallbackName = type === 'expense' ? 'Other' : 'Other Income';
        category = await prisma.category.findFirst({ where: { userId, type, normalizedName: normalizeName(fallbackName) } });
      }
      if (!category) throw new Error('No matching category was found.');
      const tx = await prisma.transaction.create({
        data: {
          userId,
          categoryId: category.id,
          type,
          amount: amount.toFixed(2),
          occurredAt: new Date(),
          occurredOn: dateOnly(today),
          note: typeof payload.note === 'string' ? payload.note.slice(0, 500) : null,
          paymentMethod: 'other',
        },
        include: { category: true },
      });
      const { evaluateAchievements } = await import('./achievements');
      await evaluateAchievements(userId, 'transaction_created');
      return tx;
    }
    case 'log_habit': {
      const habit = await prisma.habit.findFirst({ where: { id: payload.habitId, userId, deletedAt: null } });
      if (!habit) throw new Error('Habit not found.');
      const date = payload.date && /^\d{4}-\d{2}-\d{2}$/.test(payload.date) ? payload.date : today;
      if (date < habit.scheduleEffectiveFrom.toISOString().slice(0, 10)) throw new Error('Cannot log a date before the habit started.');
      const value = Number.isFinite(Number(payload.value)) ? Math.max(0, Number(payload.value)) : Number(habit.target);
      const log = await prisma.habitLog.upsert({
        where: { habitId_localDate: { habitId: habit.id, localDate: dateOnly(date) } },
        create: { userId, habitId: habit.id, localDate: dateOnly(date), value },
        update: { value, version: { increment: 1 }, recordedAt: new Date() },
      });
      const streak = await maxCurrentStreak(userId, today);
      const { evaluateAchievements } = await import('./achievements');
      await evaluateAchievements(userId, 'habit_streak', { value: streak });
      return log;
    }
    case 'create_reminder': {
      const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 160) : '';
      if (!title) throw new Error('Reminder title is required.');
      const scheduled = payload.scheduledAt ? new Date(payload.scheduledAt) : new Date(Date.now() + 3600000);
      if (Number.isNaN(scheduled.getTime())) throw new Error('A valid scheduled time is required.');
      return prisma.reminder.create({
        data: { userId, title, scheduledAt: scheduled, timezone: typeof payload.timezone === 'string' ? payload.timezone : profile.timezone, enabled: true },
      });
    }
    default:
      throw new Error('This action is not supported.');
  }
}

export { randomUUID };
