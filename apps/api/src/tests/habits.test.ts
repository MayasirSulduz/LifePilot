import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { addDays, todayInTimezone } from '@lifepilot/shared';
import { app } from '../app';
import { prisma } from '../lib/prisma';
import { dateOnly } from '../lib/http';
import { login } from './setup';

describe('habits: schedule, check-ins and streaks', () => {
  it('counts consecutive scheduled completions and ignores unscheduled days', async () => {
    const user = await login(app);
    const today = todayInTimezone('Asia/Kolkata');
    const created = await user.agent
      .post('/v1/habits')
      .set('Authorization', user.auth)
      .send({ name: 'Drink water', unit: 'litres', target: 2, schedule: { frequency: 'daily', interval: 1 } });
    expect(created.status).toBe(201);
    const habit = created.body.data;
    // Backdate the habit's start so we can verify a multi-day streak (new habits cannot be logged before their start date).
    const start = dateOnly(addDays(today, -5));
    await prisma.habit.update({ where: { id: habit.id }, data: { scheduleEffectiveFrom: start } });
    await prisma.habitScheduleVersion.updateMany({ where: { habitId: habit.id }, data: { effectiveFrom: start } });

    const beforeStart = await user.agent.put(`/v1/habit-logs/${habit.id}/${addDays(today, -6)}`).set('Authorization', user.auth).send({ value: 2 });
    expect(beforeStart.status).toBe(400);

    for (const date of [addDays(today, -2), addDays(today, -1), today]) {
      const logged = await user.agent.put(`/v1/habit-logs/${habit.id}/${date}`).set('Authorization', user.auth).send({ value: 2 });
      expect(logged.status).toBe(201);
      expect(logged.body.data.completed).toBe(true);
    }

    const stats = await user.agent.get(`/v1/habits/stats?habitId=${habit.id}&from=${addDays(today, -6)}&to=${today}`).set('Authorization', user.auth);
    expect(stats.status).toBe(200);
    expect(stats.body.data.currentStreak).toBe(3);
    expect(stats.body.data.bestStreak).toBe(3);
    expect(stats.body.data.completedDays).toBe(3);

    const detail = await user.agent.get(`/v1/habits/${habit.id}?date=${today}`).set('Authorization', user.auth);
    expect(detail.status).toBe(200);
    expect(detail.body.data.completed).toBe(true);
  });

  it('supports weekly schedules and keeps past logs when schedule changes', async () => {
    const user = await login(app);
    const today = todayInTimezone('Asia/Kolkata');
    const created = await user.agent
      .post('/v1/habits')
      .set('Authorization', user.auth)
      .send({ name: 'Weekly review', unit: 'times', target: 1, schedule: { frequency: 'weekly', interval: 1, weekdays: [1] } });
    expect(created.status).toBe(201);
    const habit = created.body.data;

    const todayLog = await user.agent.put(`/v1/habit-logs/${habit.id}/${today}`).set('Authorization', user.auth).send({ value: 1 });
    expect(todayLog.status).toBe(201);
    const idempotentRetry = await user.agent.put(`/v1/habit-logs/${habit.id}/${today}`).set('Authorization', user.auth).send({ value: 1 });
    expect(idempotentRetry.status).toBe(200);
    expect(idempotentRetry.body.data.version).toBe(todayLog.body.data.version);

    const updated = await user.agent
      .patch(`/v1/habits/${habit.id}`)
      .set('Authorization', user.auth)
      .send({ schedule: { frequency: 'daily', interval: 1 }, effectiveFrom: addDays(today, 1), expectedVersion: habit.version });
    expect(updated.status).toBe(200);

    const stats = await user.agent.get(`/v1/habits/stats?habitId=${habit.id}&from=${addDays(today, -7)}&to=${addDays(today, 1)}`).set('Authorization', user.auth);
    expect(stats.status).toBe(200);
    const detail = await user.agent.get(`/v1/habits/${habit.id}?date=${today}`).set('Authorization', user.auth);
    expect(detail.status).toBe(200);
    expect(detail.body.data.logs.some((l: { localDate: string; value: number }) => l.localDate.slice(0, 10) === today && l.value === 1)).toBe(true);
  });

  it('validates logging and daily dashboard aggregation', async () => {
    const user = await login(app);
    const today = todayInTimezone('Asia/Kolkata');
    const created = await user.agent.post('/v1/habits').set('Authorization', user.auth).send({ name: 'Walk', unit: 'steps', target: 5000, schedule: { frequency: 'daily', interval: 1 } });
    const habit = created.body.data;
    const tooEarly = await user.agent.put(`/v1/habit-logs/${habit.id}/${addDays(today, -400)}`).set('Authorization', user.auth).send({ value: 5000 });
    expect(tooEarly.status).toBe(400);
    await user.agent.put(`/v1/habit-logs/${habit.id}/${today}`).set('Authorization', user.auth).send({ value: 6000 });
    const dashboard = await user.agent.get(`/v1/dashboard?date=${today}`).set('Authorization', user.auth);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.habits.scheduled).toBe(1);
    expect(dashboard.body.data.habits.completed).toBe(1);
    expect(dashboard.body.data.habits.items[0].currentStreak).toBe(1);
    const briefing = await user.agent.get(`/v1/dashboard/briefing?date=${today}`).set('Authorization', user.auth);
    expect(briefing.status).toBe(200);
    expect(briefing.body.data.summary).toContain('1 of 1 habits done');
  });
});
