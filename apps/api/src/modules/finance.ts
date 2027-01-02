import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import {
  addDays,
  budgetUpdateSchema,
  budgetUpsertSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  errorCodes,
  monthKeyFromDate,
  savingsContributionSchema,
  savingsGoalCreateSchema,
  savingsGoalUpdateSchema,
  subscriptionCreateSchema,
  subscriptionUpdateSchema,
  todayInTimezone,
  transactionCreateSchema,
  transactionUpdateSchema,
} from '@lifepilot/shared';
import { prisma } from '../lib/prisma';
import {
  asyncHandler,
  assertVersion,
  badRequest,
  conflict,
  dataResponse,
  dateOnly,
  firstParam,
  monthRange,
  monthStart,
  normalizeName,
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

export const financeRouter = Router();
financeRouter.use(requireAuth);

function parseMonth(value: unknown, timezone: string): string {
  const text = firstParam(value);
  if (text && /^\d{4}-\d{2}$/.test(text)) return text;
  return monthKeyFromDate(todayInTimezone(timezone));
}

function parseDateParam(value: unknown): string | undefined {
  const text = firstParam(value);
  return text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : undefined;
}

async function getUserContext(userId: string) {
  const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
  return { timezone: profile.timezone, today: todayInTimezone(profile.timezone) };
}

function buildTransactionWhere(userId: string, query: Record<string, unknown>, today: string): Prisma.TransactionWhereInput {
  const where: Prisma.TransactionWhereInput = { userId, deletedAt: null };
  const type = firstParam(query.type);
  const categoryId = firstParam(query.categoryId);
  const from = parseDateParam(query.from);
  const to = parseDateParam(query.to);
  const q = firstParam(query.q)?.trim();
  if (type === 'income' || type === 'expense') where.type = type;
  if (categoryId) where.categoryId = categoryId;
  if (from || to) {
    where.occurredOn = {
      ...(from ? { gte: dateOnly(from) } : {}),
      ...(to ? { lt: dateOnly(addDays(to, 1)) } : {}),
    };
  }
  if (q) {
    where.OR = [
      { note: { contains: q, mode: 'insensitive' } },
      { category: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }
  if (parseBooleanQuery(query.includeDeleted) === true) delete where.deletedAt;
  const updatedSince = firstParam(query.updatedSince);
  if (updatedSince) {
    const parsed = new Date(updatedSince);
    if (!Number.isNaN(parsed.getTime())) where.updatedAt = { gte: parsed };
  }
  void today;
  return where;
}

// ───────────────────────────── Categories ─────────────────────────────

financeRouter.get(
  '/categories',
  asyncHandler(async (req, res) => {
    const includeArchived = parseBooleanQuery(req.query.includeArchived) === true;
    const type = firstParam(req.query.type);
    const rows = await prisma.category.findMany({
      where: {
        userId: req.user!.userId,
        ...(includeArchived ? {} : { archivedAt: null }),
        ...(type === 'income' || type === 'expense' ? { type } : {}),
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
    return dataResponse(res, rows);
  }),
);

financeRouter.post(
  '/categories',
  asyncHandler(async (req, res) => {
    const body = validate(categoryCreateSchema, req.body);
    const userId = req.user!.userId;
    const normalized = normalizeName(body.name);
    const existing = await prisma.category.findUnique({ where: { userId_type_normalizedName: { userId, type: body.type, normalizedName: normalized } } });
    if (existing) {
      if (existing.archivedAt) {
        const restored = await prisma.category.update({ where: { id: existing.id }, data: { archivedAt: null, name: body.name, version: { increment: 1 } } });
        return dataResponse(res, restored, 201);
      }
      throw conflict(errorCodes.DUPLICATE, 'A category with that name already exists.');
    }
    const created = await prisma.category.create({ data: { userId, name: body.name, normalizedName: normalized, type: body.type } });
    return dataResponse(res, created, 201);
  }),
);

financeRouter.get(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    const category = await prisma.category.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!category) throw notFound('Category');
    return dataResponse(res, category);
  }),
);

financeRouter.patch(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    const body = validate(categoryUpdateSchema, req.body);
    const existing = await prisma.category.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Category');
    assertVersion(existing.version, body.expectedVersion);
    const normalized = body.name ? normalizeName(body.name) : existing.normalizedName;
    if (body.name) {
      const duplicate = await prisma.category.findFirst({
        where: { userId: existing.userId, type: existing.type, normalizedName: normalized, id: { not: existing.id } },
      });
      if (duplicate) throw conflict(errorCodes.DUPLICATE, 'A category with that name already exists.');
    }
    const updated = await prisma.category.update({
      where: { id: existing.id },
      data: {
        ...(body.name ? { name: body.name, normalizedName: normalized } : {}),
        ...(body.archived !== undefined ? { archivedAt: body.archived ? existing.archivedAt ?? new Date() : null } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

financeRouter.delete(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.category.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Category');
    const [txCount, budgetCount] = await Promise.all([
      prisma.transaction.count({ where: { categoryId: existing.id, userId: existing.userId } }),
      prisma.budget.count({ where: { categoryId: existing.id, userId: existing.userId } }),
    ]);
    if (txCount > 0 || budgetCount > 0) {
      await prisma.category.update({ where: { id: existing.id }, data: { archivedAt: existing.archivedAt ?? new Date(), version: { increment: 1 } } });
    } else {
      await prisma.category.delete({ where: { id: existing.id } });
    }
    return res.status(204).send();
  }),
);

// ───────────────────────────── Transactions ─────────────────────────────

financeRouter.get(
  '/transactions',
  asyncHandler(async (req, res) => {
    const ctx = await getUserContext(req.user!.userId);
    const page = pageOptions(req.query as Record<string, unknown>);
    const where = buildTransactionWhere(req.user!.userId, req.query as Record<string, unknown>, ctx.today);
    const rows = await prisma.transaction.findMany({
      where,
      include: { category: true },
      orderBy: [{ occurredOn: 'desc' }, { occurredAt: 'desc' }, { createdAt: 'desc' }],
      ...paginationArgs(page),
    });
    return res.json(paginated(rows, page.limit));
  }),
);

financeRouter.get(
  '/transactions/totals',
  asyncHandler(async (req, res) => {
    const ctx = await getUserContext(req.user!.userId);
    const where = buildTransactionWhere(req.user!.userId, req.query as Record<string, unknown>, ctx.today);
    const groups = await prisma.transaction.groupBy({ by: ['type'], where, _sum: { amount: true }, _count: { _all: true } });
    const income = Number(groups.find((g) => g.type === 'income')?._sum.amount ?? 0);
    const expenses = Number(groups.find((g) => g.type === 'expense')?._sum.amount ?? 0);
    const count = groups.reduce((sum, g) => sum + g._count._all, 0);
    return dataResponse(res, { income, expenses, balance: Math.round((income - expenses) * 100) / 100, count });
  }),
);

financeRouter.get(
  '/transactions/:id',
  asyncHandler(async (req, res) => {
    const transaction = await prisma.transaction.findFirst({
      where: { id: String(req.params.id), userId: req.user!.userId },
      include: { category: true },
    });
    if (!transaction) throw notFound('Transaction');
    return dataResponse(res, transaction);
  }),
);

financeRouter.post(
  '/transactions',
  asyncHandler(async (req, res) => {
    const body = validate(transactionCreateSchema, req.body);
    const userId = req.user!.userId;
    if (body.occurredOn && !isValidDateOnly(body.occurredOn)) {
      throw badRequest('Date must be a valid YYYY-MM-DD date.', { occurredOn: ['Invalid date'] });
    }
    if (body.id) {
      const existing = await prisma.transaction.findUnique({ where: { id: body.id }, include: { category: true } });
      if (existing) {
        if (existing.userId !== userId) throw conflict(errorCodes.DUPLICATE, 'Transaction id already in use.');
        return dataResponse(res, existing, 200);
      }
    }
    const category = await prisma.category.findFirst({ where: { id: body.categoryId, userId } });
    if (!category) throw badRequest('Category was not found.', { categoryId: ['Category not found'] });
    if (category.archivedAt) throw badRequest('This category is archived.', { categoryId: ['Category is archived'] });
    if (category.type !== body.type) throw badRequest('Category type does not match the transaction type.', { categoryId: ['Category type mismatch'] });
    const ctx = await getUserContext(userId);
    const occurredAt = body.occurredAt ? new Date(body.occurredAt) : new Date();
    const occurredOn = body.occurredOn ? dateOnly(body.occurredOn) : dateOnly(todayForInstant(occurredAt, ctx.timezone));
    const created = await prisma.transaction.create({
      data: {
        id: body.id ?? randomUUID(),
        userId,
        categoryId: category.id,
        type: body.type,
        amount: body.amount.toFixed(2),
        occurredAt,
        occurredOn,
        note: body.note ?? null,
        paymentMethod: body.paymentMethod ?? null,
      },
      include: { category: true },
    });
    await evaluateAchievements(userId, 'transaction_created');
    return dataResponse(res, created, 201);
  }),
);

financeRouter.patch(
  '/transactions/:id',
  asyncHandler(async (req, res) => {
    const body = validate(transactionUpdateSchema, req.body);
    const userId = req.user!.userId;
    const existing = await prisma.transaction.findFirst({ where: { id: String(req.params.id), userId, deletedAt: null } });
    if (!existing) throw notFound('Transaction');
    if (body.occurredOn && !isValidDateOnly(body.occurredOn)) {
      throw badRequest('Date must be a valid YYYY-MM-DD date.', { occurredOn: ['Invalid date'] });
    }
    assertVersion(existing.version, body.expectedVersion);
    const nextType = body.type ?? existing.type;
    const nextCategoryId = body.categoryId ?? existing.categoryId;
    const category = await prisma.category.findFirst({ where: { id: nextCategoryId, userId } });
    if (!category) throw badRequest('Category was not found.', { categoryId: ['Category not found'] });
    if (category.type !== nextType) throw badRequest('Category type does not match the transaction type.', { categoryId: ['Category type mismatch'] });
    if (body.categoryId && body.categoryId !== existing.categoryId && category.archivedAt) throw badRequest('This category is archived.');
    const ctx = await getUserContext(userId);
    let occurredAt = existing.occurredAt;
    let occurredOn = existing.occurredOn;
    if (body.occurredAt) {
      occurredAt = new Date(body.occurredAt);
      occurredOn = dateOnly(todayForInstant(occurredAt, ctx.timezone));
    }
    if (body.occurredOn) occurredOn = dateOnly(body.occurredOn);
    const updated = await prisma.transaction.update({
      where: { id: existing.id },
      data: {
        ...(body.type !== undefined ? { type: body.type } : {}),
        ...(body.amount !== undefined ? { amount: body.amount.toFixed(2) } : {}),
        ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}),
        occurredAt,
        occurredOn,
        ...(body.note !== undefined ? { note: body.note } : {}),
        ...(body.paymentMethod !== undefined ? { paymentMethod: body.paymentMethod } : {}),
        version: { increment: 1 },
      },
      include: { category: true },
    });
    return dataResponse(res, updated);
  }),
);

financeRouter.delete(
  '/transactions/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.transaction.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Transaction');
    await prisma.transaction.update({ where: { id: existing.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function todayForInstant(instant: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}

// ───────────────────────────── Summary & reports ─────────────────────────────

financeRouter.get(
  '/finance/summary',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const ctx = await getUserContext(userId);
    const month = parseMonth(req.query.month, ctx.timezone);
    const { start, endExclusive } = monthRange(month);
    const baseWhere: Prisma.TransactionWhereInput = { userId, deletedAt: null, occurredOn: { gte: start, lt: endExclusive } };
    const [groups, categoryGroups, categories, budgets, budgetsRaw, recent] = await Promise.all([
      prisma.transaction.groupBy({ by: ['type'], where: baseWhere, _sum: { amount: true } }),
      prisma.transaction.groupBy({ by: ['categoryId', 'type'], where: baseWhere, _sum: { amount: true } }),
      prisma.category.findMany({ where: { userId } }),
      prisma.budget.findMany({ where: { userId, month: start }, include: { category: true } }),
      Promise.resolve(null),
      prisma.transaction.findMany({ where: baseWhere, include: { category: true }, orderBy: [{ occurredOn: 'desc' }, { occurredAt: 'desc' }], take: 5 }),
    ]);
    void budgetsRaw;
    const income = Number(groups.find((g) => g.type === 'income')?._sum.amount ?? 0);
    const expenses = Number(groups.find((g) => g.type === 'expense')?._sum.amount ?? 0);
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const categoryTotals = categoryGroups.map((g) => ({
      categoryId: g.categoryId,
      categoryName: catMap.get(g.categoryId)?.name ?? 'Unknown',
      type: g.type,
      total: Number(g._sum.amount ?? 0),
    }));
    const spendByCategory = new Map(categoryGroups.filter((g) => g.type === 'expense').map((g) => [g.categoryId, Number(g._sum.amount ?? 0)]));
    const budgetRows = budgets.map((b) => {
      const spent = spendByCategory.get(b.categoryId) ?? 0;
      const limit = Number(b.limitAmount);
      return {
        ...b,
        spent,
        remaining: Math.round((limit - spent) * 100) / 100,
        overspent: spent > limit,
      };
    });
    return dataResponse(res, {
      month,
      income: Math.round(income * 100) / 100,
      expenses: Math.round(expenses * 100) / 100,
      balance: Math.round((income - expenses) * 100) / 100,
      categoryTotals,
      budgets: budgetRows,
      recentTransactions: recent,
    });
  }),
);

financeRouter.get(
  '/finance/reports',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const ctx = await getUserContext(userId);
    const defaultMonth = monthKeyFromDate(ctx.today);
    const defaultFrom = `${defaultMonth}-01`;
    const fromText = parseDateParam(req.query.from) ?? defaultFrom;
    const toText = parseDateParam(req.query.to) ?? ctx.today;
    if (fromText > toText) throw badRequest('from must be on or before to.');
    const type = firstParam(req.query.type);
    const categoryId = firstParam(req.query.categoryId);
    const where: Prisma.TransactionWhereInput = {
      userId,
      deletedAt: null,
      occurredOn: { gte: dateOnly(fromText), lt: dateOnly(addDays(toText, 1)) },
      ...(type === 'income' || type === 'expense' ? { type } : {}),
      ...(categoryId ? { categoryId } : {}),
    };
    const [rows, groups, categoryGroups, categories] = await Promise.all([
      prisma.transaction.findMany({ where, include: { category: true }, orderBy: [{ occurredOn: 'asc' }, { createdAt: 'asc' }] }),
      prisma.transaction.groupBy({ by: ['type'], where, _sum: { amount: true } }),
      prisma.transaction.groupBy({ by: ['categoryId', 'type'], where, _sum: { amount: true } }),
      prisma.category.findMany({ where: { userId } }),
    ]);
    const income = Number(groups.find((g) => g.type === 'income')?._sum.amount ?? 0);
    const expenses = Number(groups.find((g) => g.type === 'expense')?._sum.amount ?? 0);
    const catMap = new Map(categories.map((c) => [c.id, c.name]));
    const categoryTotals = categoryGroups
      .map((g) => ({ categoryId: g.categoryId, categoryName: catMap.get(g.categoryId) ?? 'Unknown', type: g.type, total: Math.round(Number(g._sum.amount ?? 0) * 100) / 100 }))
      .sort((a, b) => b.total - a.total);

    if (firstParam(req.query.format) === 'csv') {
      const escape = (value: unknown) => {
        const text = value === null || value === undefined ? '' : String(value);
        return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
      };
      const lines = ['date,type,category,amount,note,payment_method'];
      for (const row of rows) {
        lines.push(
          [row.occurredOn.toISOString().slice(0, 10), row.type, row.category.name, Number(row.amount).toFixed(2), row.note ?? '', row.paymentMethod ?? '']
            .map(escape)
            .join(','),
        );
      }
      const csv = `\uFEFF${lines.join('\r\n')}\r\n`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="lifepilot-finance-${fromText}-to-${toText}.csv"`);
      res.setHeader('X-Total-Income', income.toFixed(2));
      res.setHeader('X-Total-Expenses', expenses.toFixed(2));
      return res.send(csv);
    }

    return dataResponse(res, {
      period: { from: fromText, to: toText },
      income: Math.round(income * 100) / 100,
      expenses: Math.round(expenses * 100) / 100,
      balance: Math.round((income - expenses) * 100) / 100,
      categoryTotals,
      transactionCount: rows.length,
    });
  }),
);

// ───────────────────────────── Budgets ─────────────────────────────

async function budgetWithActual(userId: string, budget: { id: string; categoryId: string; month: Date; limitAmount: Prisma.Decimal; version: number }, category?: unknown) {
  const start = budget.month;
  const endExclusive = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const agg = await prisma.transaction.aggregate({
    where: { userId, deletedAt: null, type: 'expense', categoryId: budget.categoryId, occurredOn: { gte: start, lt: endExclusive } },
    _sum: { amount: true },
  });
  const limit = Number(budget.limitAmount);
  const spent = Number(agg._sum.amount ?? 0);
  return {
    ...budget,
    ...(category ? { category } : {}),
    month: start.toISOString().slice(0, 7),
    limitAmount: limit,
    spent: Math.round(spent * 100) / 100,
    remaining: Math.round((limit - spent) * 100) / 100,
    overspent: spent > limit,
  };
}

financeRouter.get(
  '/budgets',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const ctx = await getUserContext(userId);
    const month = parseMonth(req.query.month, ctx.timezone);
    const start = monthStart(month);
    const budgets = await prisma.budget.findMany({ where: { userId, month: start }, include: { category: true }, orderBy: { createdAt: 'asc' } });
    const rows = await Promise.all(budgets.map((b) => budgetWithActual(userId, b, b.category)));
    return dataResponse(res, rows);
  }),
);

financeRouter.post(
  '/budgets',
  asyncHandler(async (req, res) => {
    const body = validate(budgetUpsertSchema, req.body);
    const userId = req.user!.userId;
    const category = await prisma.category.findFirst({ where: { id: body.categoryId, userId } });
    if (!category) throw badRequest('Category was not found.', { categoryId: ['Category not found'] });
    if (category.type !== 'expense') throw badRequest('Budgets can only be set for expense categories.', { categoryId: ['Must be an expense category'] });
    const existing = await prisma.budget.findUnique({ where: { userId_categoryId_month: { userId, categoryId: body.categoryId, month: monthStart(body.month) } } });
    if (existing) throw conflict(errorCodes.DUPLICATE, 'A budget already exists for this category and month.');
    const created = await prisma.budget.create({
      data: { userId, categoryId: body.categoryId, month: monthStart(body.month), limitAmount: body.limitAmount.toFixed(2) },
      include: { category: true },
    });
    await evaluateAchievements(userId, 'budget_created');
    return dataResponse(res, await budgetWithActual(userId, created, created.category), 201);
  }),
);

financeRouter.get(
  '/budgets/:id',
  asyncHandler(async (req, res) => {
    const budget = await prisma.budget.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId }, include: { category: true } });
    if (!budget) throw notFound('Budget');
    return dataResponse(res, await budgetWithActual(req.user!.userId, budget, budget.category));
  }),
);

financeRouter.patch(
  '/budgets/:id',
  asyncHandler(async (req, res) => {
    const body = validate(budgetUpdateSchema, req.body);
    const userId = req.user!.userId;
    const existing = await prisma.budget.findFirst({ where: { id: String(req.params.id), userId } });
    if (!existing) throw notFound('Budget');
    assertVersion(existing.version, body.expectedVersion);
    const updated = await prisma.budget.update({
      where: { id: existing.id },
      data: { limitAmount: body.limitAmount.toFixed(2), version: { increment: 1 } },
      include: { category: true },
    });
    return dataResponse(res, await budgetWithActual(userId, updated, updated.category));
  }),
);

financeRouter.delete(
  '/budgets/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.budget.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Budget');
    await prisma.budget.delete({ where: { id: existing.id } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Savings goals ─────────────────────────────

async function savingsWithTotal(goal: { id: string; userId: string; targetAmount: Prisma.Decimal; [key: string]: unknown }) {
  const agg = await prisma.savingsContribution.aggregate({ where: { userId: goal.userId, goalId: goal.id }, _sum: { amount: true } });
  const currentAmount = Number(agg._sum.amount ?? 0);
  const target = Number(goal.targetAmount);
  return {
    ...goal,
    targetAmount: target,
    currentAmount: Math.round(currentAmount * 100) / 100,
    remainingAmount: Math.max(0, Math.round((target - currentAmount) * 100) / 100),
    progressPercent: target > 0 ? Math.min(100, Math.round((currentAmount / target) * 100)) : 0,
  };
}

financeRouter.get(
  '/savings-goals',
  asyncHandler(async (req, res) => {
    const includeArchived = parseBooleanQuery(req.query.includeArchived) === true;
    const status = firstParam(req.query.status);
    const rows = await prisma.savingsGoal.findMany({
      where: {
        userId: req.user!.userId,
        deletedAt: null,
        ...(includeArchived ? {} : { status: { not: 'archived' } }),
        ...(status ? { status } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return dataResponse(res, await Promise.all(rows.map((g) => savingsWithTotal(g))));
  }),
);

financeRouter.post(
  '/savings-goals',
  asyncHandler(async (req, res) => {
    const body = validate(savingsGoalCreateSchema, req.body);
    const created = await prisma.savingsGoal.create({
      data: {
        userId: req.user!.userId,
        title: body.title,
        targetAmount: body.targetAmount.toFixed(2),
        deadline: body.deadline ? dateOnly(body.deadline) : null,
        status: body.status,
      },
    });
    return dataResponse(res, await savingsWithTotal(created), 201);
  }),
);

financeRouter.get(
  '/savings-goals/:id',
  asyncHandler(async (req, res) => {
    const goal = await prisma.savingsGoal.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!goal) throw notFound('Savings goal');
    const contributions = await prisma.savingsContribution.findMany({ where: { userId: req.user!.userId, goalId: goal.id }, orderBy: { occurredOn: 'desc' } });
    return dataResponse(res, { ...(await savingsWithTotal(goal)), contributions });
  }),
);

financeRouter.patch(
  '/savings-goals/:id',
  asyncHandler(async (req, res) => {
    const body = validate(savingsGoalUpdateSchema, req.body);
    const userId = req.user!.userId;
    const existing = await prisma.savingsGoal.findFirst({ where: { id: String(req.params.id), userId, deletedAt: null } });
    if (!existing) throw notFound('Savings goal');
    assertVersion(existing.version, body.expectedVersion);
    const updated = await prisma.savingsGoal.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.targetAmount !== undefined ? { targetAmount: body.targetAmount.toFixed(2) } : {}),
        ...(body.deadline !== undefined ? { deadline: body.deadline ? dateOnly(body.deadline) : null } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, await savingsWithTotal(updated));
  }),
);

financeRouter.delete(
  '/savings-goals/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.savingsGoal.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Savings goal');
    await prisma.savingsGoal.update({ where: { id: existing.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

async function savingsTotal(userId: string, goalId: string): Promise<number> {
  const agg = await prisma.savingsContribution.aggregate({ where: { userId, goalId }, _sum: { amount: true } });
  return Number(agg._sum.amount ?? 0);
}

financeRouter.get(
  '/savings-goals/:id/contributions',
  asyncHandler(async (req, res) => {
    const goal = await prisma.savingsGoal.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!goal) throw notFound('Savings goal');
    const rows = await prisma.savingsContribution.findMany({ where: { userId: req.user!.userId, goalId: goal.id }, orderBy: { occurredOn: 'desc' } });
    return dataResponse(res, rows);
  }),
);

financeRouter.post(
  '/savings-goals/:id/contributions',
  asyncHandler(async (req, res) => {
    const body = validate(savingsContributionSchema, req.body);
    const userId = req.user!.userId;
    const goal = await prisma.savingsGoal.findFirst({ where: { id: String(req.params.id), userId, deletedAt: null } });
    if (!goal) throw notFound('Savings goal');
    if (goal.status === 'archived') throw conflict(errorCodes.CONFLICT, 'This savings goal is archived.');
    const idempotencyKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;
    if (idempotencyKey) {
      const existing = await prisma.savingsContribution.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
      if (existing) {
        if (existing.goalId !== goal.id) throw conflict(errorCodes.IDEMPOTENCY_MISMATCH, 'This idempotency key was used for another goal.');
        return dataResponse(res, existing, 200);
      }
    }
    let amount = body.amount;
    let reversesContributionId: string | null = null;
    if (body.reversesContributionId) {
      const original = await prisma.savingsContribution.findFirst({ where: { id: body.reversesContributionId, userId, goalId: goal.id } });
      if (!original) throw badRequest('Original contribution was not found.', { reversesContributionId: ['Not found'] });
      if (original.reversesContributionId) throw badRequest('A reversal entry cannot itself be reversed.', { reversesContributionId: ['Not reversible'] });
      const already = await prisma.savingsContribution.findUnique({ where: { reversesContributionId: original.id } });
      if (already) throw conflict(errorCodes.CONFLICT, 'This contribution has already been reversed.');
      amount = -Number(original.amount);
      reversesContributionId = original.id;
    }
    const current = await savingsTotal(userId, goal.id);
    if (current + amount < 0) throw badRequest('Contribution would make the saved amount negative.', { amount: ['Resulting total cannot be negative'] });
    const ctx = await getUserContext(userId);
    const created = await prisma.savingsContribution.create({
      data: {
        userId,
        goalId: goal.id,
        amount: amount.toFixed(2),
        occurredOn: dateOnly(body.occurredOn ?? ctx.today),
        note: body.note ?? null,
        reversesContributionId,
        idempotencyKey: idempotencyKey ?? null,
      },
    });
    return dataResponse(res, { ...created, currentAmount: Math.round((current + amount) * 100) / 100 }, 201);
  }),
);

// ───────────────────────────── Subscriptions ─────────────────────────────

financeRouter.get(
  '/subscriptions',
  asyncHandler(async (req, res) => {
    const includeArchived = parseBooleanQuery(req.query.includeArchived) === true;
    const enabled = parseBooleanQuery(req.query.enabled);
    const rows = await prisma.subscription.findMany({
      where: {
        userId: req.user!.userId,
        ...(includeArchived ? {} : { archivedAt: null }),
        ...(enabled !== undefined ? { enabled } : {}),
      },
      orderBy: [{ nextRenewal: 'asc' }, { name: 'asc' }],
    });
    return dataResponse(res, rows);
  }),
);

financeRouter.post(
  '/subscriptions',
  asyncHandler(async (req, res) => {
    const body = validate(subscriptionCreateSchema, req.body);
    const created = await prisma.subscription.create({
      data: {
        userId: req.user!.userId,
        name: body.name,
        amount: body.amount.toFixed(2),
        cycle: body.cycle,
        nextRenewal: dateOnly(body.nextRenewal),
        enabled: body.enabled,
        reminderDaysBefore: body.reminderDaysBefore,
      },
    });
    return dataResponse(res, created, 201);
  }),
);

financeRouter.get(
  '/subscriptions/:id',
  asyncHandler(async (req, res) => {
    const row = await prisma.subscription.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!row) throw notFound('Subscription');
    return dataResponse(res, row);
  }),
);

financeRouter.patch(
  '/subscriptions/:id',
  asyncHandler(async (req, res) => {
    const body = validate(subscriptionUpdateSchema, req.body);
    const existing = await prisma.subscription.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Subscription');
    assertVersion(existing.version, body.expectedVersion);
    const updated = await prisma.subscription.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.amount !== undefined ? { amount: body.amount.toFixed(2) } : {}),
        ...(body.cycle !== undefined ? { cycle: body.cycle } : {}),
        ...(body.nextRenewal !== undefined ? { nextRenewal: dateOnly(body.nextRenewal) } : {}),
        ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
        ...(body.reminderDaysBefore !== undefined ? { reminderDaysBefore: body.reminderDaysBefore } : {}),
        ...(body.archived !== undefined ? { archivedAt: body.archived ? existing.archivedAt ?? new Date() : null } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

financeRouter.delete(
  '/subscriptions/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.subscription.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Subscription');
    await prisma.subscription.update({ where: { id: existing.id }, data: { archivedAt: existing.archivedAt ?? new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);
