import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../app';
import { login } from './setup';

describe('tasks: idempotency, optimistic locking, recurrence and focus', () => {
  it('replays an idempotent create and rejects the same key with a different body', async () => {
    const user = await login(app);
    const first = await user.agent
      .post('/v1/tasks')
      .set('Authorization', user.auth)
      .set('Idempotency-Key', 'create-task-key-0001')
      .send({ title: 'Buy milk', dueOn: '2026-12-18', priority: 'high' });
    expect(first.status).toBe(201);
    expect(first.body.data.title).toBe('Buy milk');

    const replay = await user.agent
      .post('/v1/tasks')
      .set('Authorization', user.auth)
      .set('Idempotency-Key', 'create-task-key-0001')
      .send({ title: 'Buy milk', dueOn: '2026-12-18', priority: 'high' });
    expect(replay.status).toBe(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.data.id).toBe(first.body.data.id);

    const mismatch = await user.agent
      .post('/v1/tasks')
      .set('Authorization', user.auth)
      .set('Idempotency-Key', 'create-task-key-0001')
      .send({ title: 'Different body' });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('IDEMPOTENCY_MISMATCH');

    const list = await user.agent.get('/v1/tasks').set('Authorization', user.auth);
    expect(list.body.data).toHaveLength(1);
  });

  it('enforces optimistic locking on updates', async () => {
    const user = await login(app);
    const created = await user.agent.post('/v1/tasks').set('Authorization', user.auth).send({ title: 'Write report' });
    const task = created.body.data;
    expect(task.version).toBe(1);

    const stale = await user.agent
      .patch(`/v1/tasks/${task.id}`)
      .set('Authorization', user.auth)
      .send({ title: 'Write final report', expectedVersion: 7 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');

    const updated = await user.agent
      .patch(`/v1/tasks/${task.id}`)
      .set('Authorization', user.auth)
      .send({ title: 'Write final report', expectedVersion: 1 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.title).toBe('Write final report');
    expect(updated.body.data.version).toBe(2);

    const completed = await user.agent
      .patch(`/v1/tasks/${task.id}`)
      .set('Authorization', user.auth)
      .send({ status: 'completed', expectedVersion: 2 });
    expect(completed.status).toBe(200);
    expect(completed.body.data.status).toBe('completed');
    expect(completed.body.data.completedAt).toBeTruthy();
  });

  it('supports subtasks, focus sessions and soft delete', async () => {
    const user = await login(app);
    const created = await user.agent.post('/v1/tasks').set('Authorization', user.auth).send({ title: 'Deep work' });
    const task = created.body.data;

    const subtask = await user.agent.post(`/v1/tasks/${task.id}/subtasks`).set('Authorization', user.auth).send({ title: 'Outline' });
    expect(subtask.status).toBe(201);
    const subUpdate = await user.agent
      .patch(`/v1/subtasks/${subtask.body.data.id}`)
      .set('Authorization', user.auth)
      .send({ completed: true, expectedVersion: 1 });
    expect(subUpdate.status).toBe(200);
    expect(subUpdate.body.data.completed).toBe(true);

    const focus = await user.agent.post('/v1/focus-sessions').set('Authorization', user.auth).send({ taskId: task.id, elapsedSeconds: 0 });
    expect([200, 201]).toContain(focus.status);
    const sessionId = focus.body.data.id;
    const paused = await user.agent.patch(`/v1/focus-sessions/${sessionId}`).set('Authorization', user.auth).send({ status: 'paused' });
    expect(paused.status).toBe(200);
    expect(paused.body.data.status).toBe('paused');
    const completedFocus = await user.agent.patch(`/v1/focus-sessions/${sessionId}`).set('Authorization', user.auth).send({ status: 'completed', elapsedSeconds: 60 });
    expect(completedFocus.status).toBe(200);
    expect(completedFocus.body.data.status).toBe('completed');

    const removed = await user.agent.delete(`/v1/tasks/${task.id}`).set('Authorization', user.auth);
    expect(removed.status).toBe(204);
    const after = await user.agent.get(`/v1/tasks/${task.id}`).set('Authorization', user.auth);
    expect(after.status).toBe(404);
    const deletedList = await user.agent.get('/v1/tasks?includeDeleted=true').set('Authorization', user.auth);
    expect(deletedList.body.data.some((t: { id: string }) => t.id === task.id)).toBe(true);
  });

  it('materializes recurring task occurrences once per series date', async () => {
    const user = await login(app);
    const created = await user.agent
      .post('/v1/tasks')
      .set('Authorization', user.auth)
      .send({ title: 'Daily review', dueOn: '2026-12-18', recurrence: { frequency: 'daily', interval: 1 } });
    expect(created.status).toBe(201);
    const first = await user.agent.get('/v1/tasks').set('Authorization', user.auth);
    const second = await user.agent.get('/v1/tasks').set('Authorization', user.auth);
    const series = second.body.data.filter((t: { title: string }) => t.title === 'Daily review');
    expect(series.length).toBeGreaterThanOrEqual(1);
    expect(new Set(series.map((t: { occurrenceOn: string | null }) => t.occurrenceOn)).size).toBe(series.length);
    expect(second.body.data.length).toBeGreaterThanOrEqual(first.body.data.length);
  });
});
