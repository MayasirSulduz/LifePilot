import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { todayInTimezone } from '@lifepilot/shared';
import { app } from '../app';
import { login } from './setup';

describe('finance: totals, budgets, savings separation and soft delete', () => {
  it('derives balance from income minus expenses, keeps savings separate, and tracks budget overspend', async () => {
    const user = await login(app);
    const today = todayInTimezone('Asia/Kolkata');
    const month = today.slice(0, 7);

    const categories = await user.agent.get('/v1/categories?includeArchived=true').set('Authorization', user.auth);
    expect(categories.status).toBe(200);
    const food = categories.body.data.find((c: { name: string; type: string }) => c.name === 'Food & Dining' && c.type === 'expense');
    const salary = categories.body.data.find((c: { name: string; type: string }) => c.name === 'Salary' && c.type === 'income');
    expect(food).toBeTruthy();
    expect(salary).toBeTruthy();

    const income = await user.agent.post('/v1/transactions').set('Authorization', user.auth).send({ type: 'income', amount: 50000, categoryId: salary.id, occurredOn: today, note: 'Monthly salary' });
    expect(income.status).toBe(201);
    const expense = await user.agent.post('/v1/transactions').set('Authorization', user.auth).send({ type: 'expense', amount: 1200, categoryId: food.id, occurredOn: today, note: 'Lunch' });
    expect(expense.status).toBe(201);

    const goal = await user.agent.post('/v1/savings-goals').set('Authorization', user.auth).send({ title: 'Emergency fund', targetAmount: 100000, deadline: '2027-12-31' });
    expect(goal.status).toBe(201);
    const contribution = await user.agent
      .post(`/v1/savings-goals/${goal.body.data.id}/contributions`)
      .set('Authorization', user.auth)
      .set('Idempotency-Key', 'savings-contrib-key-0001')
      .send({ amount: 2000, occurredOn: today, note: 'First deposit' });
    expect(contribution.status).toBe(201);
    const replay = await user.agent
      .post(`/v1/savings-goals/${goal.body.data.id}/contributions`)
      .set('Authorization', user.auth)
      .set('Idempotency-Key', 'savings-contrib-key-0001')
      .send({ amount: 2000, occurredOn: today, note: 'First deposit' });
    expect(replay.status).toBe(201);
    expect(replay.body.data.id).toBe(contribution.body.data.id);

    const budget = await user.agent.post('/v1/budgets').set('Authorization', user.auth).send({ categoryId: food.id, month, limitAmount: 1000 });
    expect([200, 201]).toContain(budget.status);

    const summary = await user.agent.get(`/v1/finance/summary?month=${month}`).set('Authorization', user.auth);
    expect(summary.status).toBe(200);
    expect(summary.body.data.income).toBe(50000);
    expect(summary.body.data.expenses).toBe(1200);
    expect(summary.body.data.balance).toBe(48800);
    const budgetRow = summary.body.data.budgets.find((b: { categoryId: string }) => b.categoryId === food.id);
    expect(budgetRow.spent).toBe(1200);
    expect(budgetRow.remaining).toBe(-200);
    expect(budgetRow.overspent).toBe(true);
    expect(summary.body.data.categoryTotals.some((c: { categoryName: string }) => c.categoryName === 'Emergency fund')).toBe(false);

    const goalDetail = await user.agent.get(`/v1/savings-goals/${goal.body.data.id}`).set('Authorization', user.auth);
    expect(goalDetail.status).toBe(200);
    expect(goalDetail.body.data.currentAmount).toBe(2000);

    const report = await user.agent.get(`/v1/finance/reports?from=${today}&to=${today}&format=csv`).set('Authorization', user.auth);
    expect(report.status).toBe(200);
    expect(report.text).toContain('50000.00');
    expect(report.text).toContain('1200.00');

    const deleted = await user.agent.delete(`/v1/transactions/${expense.body.data.id}`).set('Authorization', user.auth);
    expect(deleted.status).toBe(204);
    const afterDelete = await user.agent.get(`/v1/finance/summary?month=${month}`).set('Authorization', user.auth);
    expect(afterDelete.body.data.expenses).toBe(0);
    expect(afterDelete.body.data.balance).toBe(50000);
  });

  it('tracks user-entered subscriptions without initiating payments', async () => {
    const user = await login(app);
    const created = await user.agent
      .post('/v1/subscriptions')
      .set('Authorization', user.auth)
      .send({ name: 'Music app', amount: 199, cycle: 'monthly', nextRenewal: '2027-01-05', reminderDaysBefore: 2 });
    expect(created.status).toBe(201);
    expect(created.body.data.amount).toBe(199);
    const list = await user.agent.get('/v1/subscriptions').set('Authorization', user.auth);
    expect(list.status).toBe(200);
    expect(list.body.data.some((s: { name: string; amount: number }) => s.name === 'Music app' && s.amount === 199)).toBe(true);
  });
});
