import { describe, expect, it } from 'vitest';
import { todayInTimezone } from '@lifepilot/shared';
import { app } from '../app';
import { login } from './setup';

describe('goals, learning, notes, dashboard and global search', () => {
  it('enforces reminder, goal and transaction input validation and goal idempotency', async () => {
    const user = await login(app, 'Validation Tester');
    const today = todayInTimezone('Asia/Kolkata');

    const pastReminder = await user.agent.post('/v1/reminders').set('Authorization', user.auth).send({
      title: 'Too late',
      scheduledAt: new Date(Date.now() - 60_000).toISOString(),
      timezone: 'Asia/Kolkata',
    });
    expect(pastReminder.status).toBe(400);

    const badTimezone = await user.agent.post('/v1/reminders').set('Authorization', user.auth).send({
      title: 'Bad timezone',
      scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
      timezone: 'Not/A_Real_Zone',
    });
    expect(badTimezone.status).toBe(400);

    const goal = await user.agent.post('/v1/goals').set('Authorization', user.auth).send({ title: 'Read books', target: 10, unit: 'books' });
    expect(goal.status).toBe(201);
    const goalId = goal.body.data.id as string;

    const tooPrecise = await user.agent.post(`/v1/goals/${goalId}/logs`).set('Authorization', user.auth).send({ delta: 1.234 });
    expect(tooPrecise.status).toBe(400);
    const tooLarge = await user.agent.post(`/v1/goals/${goalId}/logs`).set('Authorization', user.auth).send({ delta: 2_000_000_000 });
    expect(tooLarge.status).toBe(400);
    const negativeProgress = await user.agent.post(`/v1/goals/${goalId}/logs`).set('Authorization', user.auth).send({ delta: -1 });
    expect(negativeProgress.status).toBe(400);

    const idempotencyKey = 'goal-idempotency-test-1';
    const first = await user.agent.post(`/v1/goals/${goalId}/logs`).set('Authorization', user.auth).set('Idempotency-Key', idempotencyKey).send({ delta: 2 });
    expect(first.status).toBe(201);
    const retry = await user.agent.post(`/v1/goals/${goalId}/logs`).set('Authorization', user.auth).set('Idempotency-Key', idempotencyKey).send({ delta: 2 });
    expect(retry.status).toBe(200);
    expect(retry.body.data.id).toBe(first.body.data.id);
    const goalAfter = await user.agent.get(`/v1/goals/${goalId}`).set('Authorization', user.auth);
    expect(goalAfter.body.data.current).toBe(2);

    const cats = await user.agent.get('/v1/categories?type=expense').set('Authorization', user.auth);
    const categoryId = cats.body.data[0].id;
    const invalidDate = await user.agent.post('/v1/transactions').set('Authorization', user.auth).send({ type: 'expense', amount: 100, categoryId, occurredOn: '2026-02-30' });
    expect(invalidDate.status).toBe(400);
    const hugeAmount = await user.agent.post('/v1/transactions').set('Authorization', user.auth).send({ type: 'expense', amount: 2_000_000_000, categoryId, occurredOn: today });
    expect(hugeAmount.status).toBe(400);
  });

  it('tracks goals with milestones and logs, learning hours, Second Brain content, dashboard and search', async () => {
    const user = await login(app, 'Ananya Rao');
    const today = todayInTimezone('Asia/Kolkata');

    // Goals + milestones + progress logs
    const goalRes = await user.agent.post('/v1/goals').set('Authorization', user.auth).send({ title: 'Run a 10K', target: 10, unit: 'km', deadline: today });
    expect(goalRes.status).toBe(201);
    const goal = goalRes.body.data;
    expect(goal.progressPercent).toBe(0);
    const logRes = await user.agent.post(`/v1/goals/${goal.id}/logs`).set('Authorization', user.auth).send({ delta: 4, occurredOn: today, note: 'Morning run' });
    expect([200, 201]).toContain(logRes.status);
    const milestoneRes = await user.agent.post(`/v1/goals/${goal.id}/milestones`).set('Authorization', user.auth).send({ title: 'Run 5K without stopping' });
    expect(milestoneRes.status).toBe(201);
    const ms = milestoneRes.body.data;
    const msDone = await user.agent.patch(`/v1/milestones/${ms.id}`).set('Authorization', user.auth).send({ status: 'completed', expectedVersion: ms.version });
    expect(msDone.status).toBe(200);
    expect(msDone.body.data.status).toBe('completed');
    const goalDetail = await user.agent.get(`/v1/goals/${goal.id}`).set('Authorization', user.auth);
    expect(goalDetail.status).toBe(200);
    expect(goalDetail.body.data.current).toBe(4);
    expect(goalDetail.body.data.progressPercent).toBe(40);
    expect(goalDetail.body.data.milestones[0].status).toBe('completed');
    const badLog = await user.agent.post(`/v1/goals/${goal.id}/logs`).set('Authorization', user.auth).send({ delta: 0 });
    expect(badLog.status).toBe(400);

    // Learning: skills, roadmap and logs
    const skillRes = await user.agent.post('/v1/skills').set('Authorization', user.auth).send({ name: 'TypeScript', level: 2, target: 5 });
    expect(skillRes.status).toBe(201);
    const skill = skillRes.body.data;
    const roadmapRes = await user.agent.post('/v1/roadmap-items').set('Authorization', user.auth).send({ skillId: skill.id, title: 'Generics deep dive' });
    expect(roadmapRes.status).toBe(201);
    const roadmapItem = roadmapRes.body.data;
    const roadmapDone = await user.agent.patch(`/v1/roadmap-items/${roadmapItem.id}`).set('Authorization', user.auth).send({ status: 'completed', expectedVersion: roadmapItem.version });
    expect(roadmapDone.status).toBe(200);
    const learningRes = await user.agent.post('/v1/learning-logs').set('Authorization', user.auth).send({ skillId: skill.id, roadmapItemId: roadmapItem.id, minutes: 90, occurredOn: today, notes: 'Generics constraints' });
    expect(learningRes.status).toBe(201);
    const learningSummary = await user.agent.get('/v1/learning/summary').set('Authorization', user.auth);
    expect(learningSummary.status).toBe(200);
    expect(learningSummary.body.data.weeklyMinutes).toBe(90);
    expect(learningSummary.body.data.weeklyHours).toBe(1.5);
    expect(learningSummary.body.data.roadmap).toEqual({ total: 1, completed: 1 });
    const learningStats = await user.agent.get('/v1/learning/stats').set('Authorization', user.auth);
    expect(learningStats.body.data.totalMinutes).toBe(90);
    expect(learningStats.body.data.bySkill[0]).toMatchObject({ skillId: skill.id, minutes: 90 });
    expect(learningStats.body.data.topicCompletionRate).toBe(100);

    // Second Brain: notes, bookmarks, snippets
    const noteRes = await user.agent.post('/v1/notes').set('Authorization', user.auth).send({ title: 'Design notes', body: 'The Design of Everyday Things', tags: ['books'] });
    expect(noteRes.status).toBe(201);
    const note = noteRes.body.data;
    const pinned = await user.agent.patch(`/v1/notes/${note.id}`).set('Authorization', user.auth).send({ pinned: true, expectedVersion: note.version });
    expect(pinned.status).toBe(200);
    expect(pinned.body.data.pinned).toBe(true);
    const bookmarkRes = await user.agent.post('/v1/bookmarks').set('Authorization', user.auth).send({ url: 'https://example.com/article', title: 'Example article', tags: ['read'] });
    expect(bookmarkRes.status).toBe(201);
    const badBookmark = await user.agent.post('/v1/bookmarks').set('Authorization', user.auth).send({ url: 'javascript:alert(1)', title: 'Unsafe' });
    expect(badBookmark.status).toBe(400);
    const snippetRes = await user.agent.post('/v1/snippets').set('Authorization', user.auth).send({ title: 'Debounce helper', language: 'typescript', code: 'export const debounce = ...', tags: ['utils'] });
    expect(snippetRes.status).toBe(201);
    const pinnedNotes = await user.agent.get('/v1/notes?pinned=true').set('Authorization', user.auth);
    expect(pinnedNotes.body.data.some((n: { id: string }) => n.id === note.id)).toBe(true);

    // Dashboard aggregates the user's owned records
    const taskRes = await user.agent.post('/v1/tasks').set('Authorization', user.auth).send({ title: 'Pay electricity bill', dueOn: today, priority: 'high' });
    expect(taskRes.status).toBe(201);
    const habitRes = await user.agent.post('/v1/habits').set('Authorization', user.auth).send({ name: 'Drink water', target: 4, unit: 'glasses', schedule: { frequency: 'daily', interval: 1 }, timezone: 'Asia/Kolkata' });
    expect(habitRes.status).toBe(201);
    const cats = await user.agent.get('/v1/categories?type=expense').set('Authorization', user.auth);
    const categoryId = cats.body.data[0].id;
    const txRes = await user.agent.post('/v1/transactions').set('Authorization', user.auth).send({ type: 'expense', amount: 300, categoryId, occurredOn: today, note: 'Electricity bill' });
    expect(txRes.status).toBe(201);

    const dashboard = await user.agent.get(`/v1/dashboard?date=${today}`).set('Authorization', user.auth);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.greetingName).toBe('Ananya Rao');
    expect(dashboard.body.data.tasks.today).toBe(1);
    expect(dashboard.body.data.tasks.priorities[0]).toMatchObject({ title: 'Pay electricity bill', priority: 'high' });
    expect(dashboard.body.data.finance.expenses).toBe(300);
    expect(dashboard.body.data.finance.balance).toBe(-300);
    expect(dashboard.body.data.habits.items[0].name).toBe('Drink water');
    expect(dashboard.body.data.goals[0]).toMatchObject({ title: 'Run a 10K', current: 4, target: 10 });
    const briefing = await user.agent.get(`/v1/dashboard/briefing?date=${today}`).set('Authorization', user.auth);
    expect(briefing.status).toBe(200);
    expect(briefing.body.data.summary).toContain('1 task due today');
    expect(briefing.body.data.summary).toContain('Balance this month');

    // Search across owned modules; vault documents are not part of search
    const searchNote = await user.agent.get('/v1/search?q=Everyday').set('Authorization', user.auth);
    expect(searchNote.status).toBe(200);
    expect(searchNote.body.data.groups.find((g: { type: string }) => g.type === 'notes').items[0].id).toBe(note.id);
    const searchSnippet = await user.agent.get('/v1/search?q=Debounce').set('Authorization', user.auth);
    expect(searchSnippet.body.data.groups.find((g: { type: string }) => g.type === 'snippets').items[0].title).toBe('Debounce helper');
    const searchTask = await user.agent.get('/v1/search?q=electricity').set('Authorization', user.auth);
    const groupTypes = searchTask.body.data.groups.map((g: { type: string }) => g.type);
    expect(groupTypes).toContain('tasks');
    expect(groupTypes).toContain('transactions');
    expect((await user.agent.get('/v1/search?q=').set('Authorization', user.auth)).body.data.groups).toEqual([]);
  });
});
