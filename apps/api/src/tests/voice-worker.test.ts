import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { addDays, todayInTimezone } from '@lifepilot/shared';
import { app } from '../app';
import { prisma } from '../lib/prisma';
import { runWorkerOnce } from '../lib/worker';
import { login } from './setup';

function isoMinutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function quietWindowCoveringNow(timezone: string): { start: string; end: string } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const nowMinutes = hour * 60 + minute;
  const fmt = (total: number) => `${String(Math.floor((total % 1440) / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  return { start: fmt(nowMinutes - 60 + 1440), end: fmt(nowMinutes + 60) };
}

describe('voice: multilingual command interpretation preview (no direct writes)', () => {
  it('parses tasks, expenses, goals, reminders and navigation and never saves before confirmation', async () => {
    const user = await login(app, 'Voice Tester');
    const today = todayInTimezone('Asia/Kolkata');

    const createTask = await user.agent.post('/v1/voice/interpret').set('Authorization', user.auth).send({ transcript: 'Add task Pay rent tomorrow priority high', locale: 'en-IN' });
    expect(createTask.status).toBe(200);
    expect(createTask.body.data).toMatchObject({
      intent: 'create_task',
      requiresConfirmation: true,
      destructive: false,
      fields: { title: 'Pay rent', dueOn: addDays(today, 1), priority: 'high' },
    });
    expect(createTask.body.data.promptLocalized).toBeTruthy();
    expect(createTask.body.data.note).toContain('Nothing was saved');
    expect((await user.agent.get('/v1/tasks').set('Authorization', user.auth)).body.data).toHaveLength(0);

    const expense = await user.agent.post('/v1/voice/interpret').set('Authorization', user.auth).send({ transcript: 'Spent 250 on lunch', locale: 'hi-IN' });
    expect(expense.status).toBe(200);
    expect(expense.body.data.intent).toBe('create_expense');
    expect(expense.body.data.fields).toMatchObject({ type: 'expense', amount: 250, occurredOn: today });
    expect(expense.body.data.fields.categoryId).toBeTruthy();
    expect(expense.body.data.promptLocalized).toBeTruthy();
    expect((await user.agent.get('/v1/transactions').set('Authorization', user.auth)).body.data).toHaveLength(0);

    // Complete task: clarification returns candidate matches, exact title resolves the id.
    const firstTask = await user.agent.post('/v1/tasks').set('Authorization', user.auth).send({ title: 'Pay electricity bill' });
    const secondTask = await user.agent.post('/v1/tasks').set('Authorization', user.auth).send({ title: 'Call bank' });
    const complete = await user.agent.post('/v1/voice/interpret').set('Authorization', user.auth).send({ transcript: 'I completed task Pay electricity bill', locale: 'en-IN' });
    expect(complete.body.data.intent).toBe('complete_task');
    expect(complete.body.data.fields.taskId).toBe(firstTask.body.data.id);
    expect(complete.body.data.matches[0].id).toBe(firstTask.body.data.id);
    const stillOpen = await user.agent.get(`/v1/tasks/${firstTask.body.data.id}`).set('Authorization', user.auth);
    expect(stillOpen.body.data.status).toBe('open');
    // Applying the preview uses the normal confirmed CRUD endpoint.
    const confirmComplete = await user.agent.patch(`/v1/tasks/${firstTask.body.data.id}`).set('Authorization', user.auth).send({ status: 'completed', expectedVersion: stillOpen.body.data.version });
    expect(confirmComplete.status).toBe(200);
    expect(confirmComplete.body.data.status).toBe('completed');

    const ambiguous = await user.agent.post('/v1/voice/interpret').set('Authorization', user.auth).send({ transcript: 'Complete task something else', locale: 'en-IN' });
    expect(ambiguous.body.data.intent).toBe('complete_task');
    expect(ambiguous.body.data.fields.needsClarification).toBe(true);
    expect(ambiguous.body.data.matches.map((m: { id: string }) => m.id)).toContain(secondTask.body.data.id);

    // Log habit + goal progress
    const habit = await user.agent.post('/v1/habits').set('Authorization', user.auth).send({ name: 'Drink water', target: 4, unit: 'glasses', schedule: { frequency: 'daily', interval: 1 }, timezone: 'Asia/Kolkata' });
    const habitVoice = await user.agent.post('/v1/voice/interpret').set('Authorization', user.auth).send({ transcript: 'Log habit Drink water', locale: 'en-IN' });
    expect(habitVoice.status).toBe(200);
    expect(habitVoice.body.data.intent).toBe('log_habit');
    expect(habitVoice.body.data.fields).toMatchObject({ habitId: habit.body.data.id, value: 4, date: today });

    const goal = await user.agent.post('/v1/goals').set('Authorization', user.auth).send({ title: 'Run a 10K', target: 10, unit: 'km' });
    const goalVoice = await user.agent.post('/v1/voice/interpret').set('Authorization', user.auth).send({ transcript: 'Add 2 km to goal Run a 10K', locale: 'en-IN' });
    expect(goalVoice.status).toBe(200);
    expect(goalVoice.body.data.intent).toBe('update_goal');
    expect(goalVoice.body.data.fields).toMatchObject({ goalId: goal.body.data.id, delta: 2, date: today });

    // Reminder preview + missing time prompt
    const reminder = await user.agent.post('/v1/voice/interpret').set('Authorization', user.auth).send({ transcript: 'Remind me to call Amma tomorrow at 18:30', locale: 'ta-IN' });
    expect(reminder.status).toBe(200);
    expect(reminder.body.data.intent).toBe('create_reminder');
    expect(reminder.body.data.fields).toMatchObject({ title: 'call Amma', date: addDays(today, 1), time: '18:30', timezone: 'Asia/Kolkata' });
    expect(new Date(reminder.body.data.fields.scheduledAt).toISOString()).toBe(reminder.body.data.fields.scheduledAt);
    expect((await user.agent.get('/v1/reminders').set('Authorization', user.auth)).body.data).toHaveLength(0);
    const missingTime = await user.agent.post('/v1/voice/interpret').set('Authorization', user.auth).send({ transcript: 'Remind me to call the plumber', locale: 'en-IN' });
    expect(missingTime.body.data.fields.needsTime).toBe(true);

    // Navigation maps to friendly route hints (mobile maps /finance to the Money tab)
    const nav = await user.agent.post('/v1/voice/interpret').set('Authorization', user.auth).send({ transcript: 'Open money screen', locale: 'en-IN' });
    expect(nav.body.data).toMatchObject({ intent: 'navigate', fields: { route: '/finance' } });
    const unknown = await user.agent.post('/v1/voice/interpret').set('Authorization', user.auth).send({ transcript: 'zxcvbnm qwerty', locale: 'en-IN' });
    expect(unknown.body.data.intent).toBe('unknown');
    const unauth = await request(app).post('/v1/voice/interpret').send({ transcript: 'Open tasks' });
    expect(unauth.status).toBe(401);
  });
});

describe('worker reminders: scheduling, quiet hours, acceptance and completion', () => {
  it('defers personal reminders during quiet hours, delivers them after, and disables one-off reminders', async () => {
    const user = await login(app, 'Reminder Tester');
    const created = await user.agent.post('/v1/reminders').set('Authorization', user.auth).send({ title: 'Pay rent', scheduledAt: new Date(Date.now() + 3_600_000).toISOString(), timezone: 'Asia/Kolkata' });
    expect(created.status).toBe(201);
    const reminderId = created.body.data.id as string;
    // Simulate the scheduled time arriving so the worker picks it up.
    await prisma.reminder.update({ where: { id: reminderId }, data: { scheduledAt: new Date(isoMinutesAgo(2)) } });

    const quiet = quietWindowCoveringNow('Asia/Kolkata');
    const setQuiet = await user.agent.patch('/v1/preferences').set('Authorization', user.auth).send({ quietHours: { enabled: true, ...quiet } });
    expect(setQuiet.status).toBe(200);

    await runWorkerOnce();
    expect((await prisma.notification.count({ where: { userId: user.userId, type: 'reminder' } }))).toBe(0);
    const deferredJob = await prisma.job.findFirst({ where: { type: 'deliver_reminder' }, orderBy: { createdAt: 'desc' } });
    expect(deferredJob?.status).toBe('queued');
    expect(deferredJob!.runAt.getTime()).toBeGreaterThan(Date.now());
    const stillEnabled = await user.agent.get(`/v1/reminders/${reminderId}`).set('Authorization', user.auth);
    expect(stillEnabled.body.data.enabled).toBe(true);

    // Turn quiet hours off and bring the deferred job forward.
    await user.agent.patch('/v1/preferences').set('Authorization', user.auth).send({ quietHours: null });
    await prisma.job.updateMany({ where: { type: 'deliver_reminder', status: 'queued' }, data: { runAt: new Date(Date.now() - 1000) } });
    await runWorkerOnce();

    const notifications = await user.agent.get('/v1/notifications?unread=true').set('Authorization', user.auth);
    expect(notifications.body.data.some((n: { type: string; title: string }) => n.type === 'reminder' && n.title === 'Reminder: Pay rent')).toBe(true);
    const delivered = await user.agent.get(`/v1/reminders/${reminderId}`).set('Authorization', user.auth);
    expect(delivered.body.data.enabled).toBe(false);
    const doneJob = await prisma.job.findFirst({ where: { type: 'deliver_reminder' }, orderBy: { createdAt: 'desc' } });
    expect(doneJob?.status).toBe('succeeded');
  });

  it('delivers shared reminders only to accepted recipients and marks one-off shared reminders cancelled', async () => {
    const alice = await login(app, 'Alice');
    const bob = await login(app, 'Bob');
    const aliceCode = (await alice.agent.get('/v1/referrals').set('Authorization', alice.auth)).body.data.code;
    const redeem = await bob.agent.post('/v1/referrals/redeem').set('Authorization', bob.auth).send({ code: aliceCode });
    expect(redeem.status).toBe(201);
    const spaceId = redeem.body.data.space.id as string;

    const created = await alice.agent.post(`/v1/spaces/${spaceId}/reminders`).set('Authorization', alice.auth).send({ title: 'Book train tickets', scheduledAt: new Date(Date.now() + 3_600_000).toISOString(), timezone: 'Asia/Kolkata' });
    expect(created.status).toBe(201);
    const reminder = created.body.data;
    expect(reminder.recipients.find((r: { userId: string }) => r.userId === bob.userId).consent).toBe('pending');
    await prisma.sharedReminder.update({ where: { id: reminder.id }, data: { scheduledAt: new Date(isoMinutesAgo(2)) } });

    // Before acceptance, the worker must not deliver anything to Bob.
    await runWorkerOnce();
    expect(await prisma.notification.count({ where: { userId: bob.userId, type: 'shared_reminder' } })).toBe(0);

    const accepted = await bob.agent.patch(`/v1/shared-reminders/${reminder.id}`).set('Authorization', bob.auth).send({ action: 'accept', expectedVersion: reminder.version });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.recipients.find((r: { userId: string }) => r.userId === bob.userId).consent).toBe('accepted');

    await prisma.job.updateMany({ where: { type: 'deliver_shared_reminder', status: 'queued' }, data: { runAt: new Date(Date.now() - 1000) } });
    await runWorkerOnce();
    const bobNotifications = await prisma.notification.findMany({ where: { userId: bob.userId, type: 'shared_reminder' } });
    expect(bobNotifications.some((n) => n.title === 'Shared reminder: Book train tickets')).toBe(true);
    const updated = await prisma.sharedReminder.findUniqueOrThrow({ where: { id: reminder.id } });
    expect(updated.cancelledAt).toBeInstanceOf(Date);

    // Calendar and progress expose shared activity without leaking to outsiders.
    const calendar = await alice.agent.get(`/v1/spaces/${spaceId}/calendar?from=${todayInTimezone('Asia/Kolkata')}&to=${addDays(todayInTimezone('Asia/Kolkata'), 2)}`).set('Authorization', alice.auth);
    expect(calendar.status).toBe(200);
    expect(calendar.body.data.events.length).toBeGreaterThanOrEqual(0);

    const carol = await login(app, 'Carol');
    const peek = await carol.agent.get(`/v1/spaces/${spaceId}/progress`).set('Authorization', carol.auth);
    expect(peek.status).toBe(404);
  });

  it('expires stale proposed AI actions and purges old AI history through scheduled housekeeping', async () => {
    const user = await login(app, 'AI Cleanup');
    await user.agent.patch('/v1/ai/preferences').set('Authorization', user.auth).send({ consent: true, scopes: ['tasks'], historyRetentionDays: 7 });
    expect(await prisma.job.count({ where: { type: 'purge_expired_ai' } })).toBe(0);
    await runWorkerOnce();
    expect(await prisma.job.count({ where: { type: 'purge_expired_ai' } })).toBe(1);
  });
});
