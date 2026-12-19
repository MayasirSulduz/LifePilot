import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../app';
import { login } from './setup';

function parseSse(text: string): Array<{ event: string; data: Record<string, unknown> }> {
  return text
    .split('\n\n')
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const lines = block.split('\n');
      const event = lines.find((l) => l.startsWith('event:'))?.slice(6).trim() ?? 'message';
      const dataText = lines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      return { event, data: JSON.parse(dataText) as Record<string, unknown> };
    });
}

describe('AI assistant: consent, scopes, streaming, confirmation and vault exclusion', () => {
  it('requires opt-in consent and enabled scopes', async () => {
    const user = await login(app);
    const conversation = await user.agent.post('/v1/ai/conversations').set('Authorization', user.auth).send({});
    expect(conversation.status).toBe(201);
    const convId = conversation.body.data.id;

    const noConsent = await user.agent.post(`/v1/ai/conversations/${convId}/messages`).set('Authorization', user.auth).send({ message: 'What are my tasks?' });
    expect(noConsent.status).toBe(403);

    const enabled = await user.agent.patch('/v1/ai/preferences').set('Authorization', user.auth).send({ consent: true, scopes: [] });
    expect(enabled.status).toBe(200);
    const noScopes = await user.agent.post(`/v1/ai/conversations/${convId}/messages`).set('Authorization', user.auth).send({ message: 'What are my tasks?' });
    expect(noScopes.status).toBe(400);

    const unrelatedScope = await user.agent.patch('/v1/ai/preferences').set('Authorization', user.auth).send({ scopes: ['finance'] });
    expect(unrelatedScope.status).toBe(200);
    const deniedScope = await user.agent.post(`/v1/ai/conversations/${convId}/messages`).set('Authorization', user.auth).send({ message: 'What are my tasks?', scopes: ['tasks'] });
    expect(deniedScope.status).toBe(403);
  });

  it('streams a scoped summary using real data and never reads vault documents', async () => {
    const user = await login(app);
    await user.agent.post('/v1/tasks').set('Authorization', user.auth).send({ title: 'Submit tax papers', dueOn: '2026-12-19' });
    await user.agent.post('/v1/notes').set('Authorization', user.auth).send({ title: 'Gift ideas', body: 'Buy a sketchbook for Maya.' });
    await user.agent.post('/v1/documents/upload').set('Authorization', user.auth).send({ name: 'Private Passport Scan.pdf', mime: 'application/pdf', size: 100 });
    await user.agent.patch('/v1/ai/preferences').set('Authorization', user.auth).send({ consent: true, scopes: ['tasks', 'notes'] });
    const conversation = await user.agent.post('/v1/ai/conversations').set('Authorization', user.auth).send({});
    const convId = conversation.body.data.id;

    const response = await user.agent
      .post(`/v1/ai/conversations/${convId}/messages`)
      .set('Authorization', user.auth)
      .send({ message: 'What are my open tasks?' });
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    const events = parseSse(response.text);
    expect(events[0]?.event).toBe('meta');
    expect(events[events.length - 1]?.event).toBe('done');
    const reply = events.filter((e) => e.event === 'delta').map((e) => String(e.data.text ?? '')).join('');
    expect(reply).toContain('Submit tax papers');
    expect(response.text).not.toContain('Private Passport');
    expect(response.text).not.toContain('vault/');

    const messages = await user.agent.get(`/v1/ai/conversations/${convId}/messages`).set('Authorization', user.auth);
    expect(messages.status).toBe(200);
    expect(messages.body.data.length).toBeGreaterThanOrEqual(2);
    expect(messages.body.data[0].role).toBe('user');
    expect(messages.body.data[1].role).toBe('assistant');
  });

  it('proposes a write action and only applies it after explicit confirmation', async () => {
    const user = await login(app);
    await user.agent.patch('/v1/ai/preferences').set('Authorization', user.auth).send({ consent: true, scopes: ['tasks', 'reminders'] });
    const conversation = await user.agent.post('/v1/ai/conversations').set('Authorization', user.auth).send({});
    const convId = conversation.body.data.id;

    const stream = await user.agent
      .post(`/v1/ai/conversations/${convId}/messages`)
      .set('Authorization', user.auth)
      .send({ message: 'add task Call the bank tomorrow' });
    expect(stream.status).toBe(200);
    const events = parseSse(stream.text);
    const meta = events.find((e) => e.event === 'meta')!;
    const actions = meta.data.actions as Array<{ id: string; status: string; actionType: string; version: number }>;
    expect(actions).toHaveLength(1);
    expect(actions[0]?.status).toBe('proposed');
    expect(actions[0]?.actionType).toBe('create_task');

    const beforeConfirm = await user.agent.get('/v1/tasks?q=Call the bank').set('Authorization', user.auth);
    expect(beforeConfirm.body.data).toHaveLength(0);

    const other = await login(app, 'Intruder');
    const hijack = await other.agent.post(`/v1/ai/actions/${actions[0]!.id}/confirm`).set('Authorization', other.auth).send({});
    expect(hijack.status).toBe(404);

    const confirmed = await user.agent.post(`/v1/ai/actions/${actions[0]!.id}/confirm`).set('Authorization', user.auth).send({ expectedVersion: actions[0]!.version });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.status).toBe('executed');

    const afterConfirm = await user.agent.get('/v1/tasks?q=Call the bank').set('Authorization', user.auth);
    expect(afterConfirm.status).toBe(200);
    expect(afterConfirm.body.data).toHaveLength(1);
    expect(afterConfirm.body.data[0].title).toBe('Call the bank');

    const replay = await user.agent.post(`/v1/ai/actions/${actions[0]!.id}/confirm`).set('Authorization', user.auth).send({});
    expect(replay.status).toBe(200);
    expect(replay.body.data.status).toBe('executed');
  });

  it('supports cancelling a proposed action and soft-deleting conversations', async () => {
    const user = await login(app);
    await user.agent.patch('/v1/ai/preferences').set('Authorization', user.auth).send({ consent: true, scopes: ['tasks'] });
    const conversation = await user.agent.post('/v1/ai/conversations').set('Authorization', user.auth).send({});
    const convId = conversation.body.data.id;
    const stream = await user.agent.post(`/v1/ai/conversations/${convId}/messages`).set('Authorization', user.auth).send({ message: 'add task Water the plants' });
    const meta = parseSse(stream.text).find((e) => e.event === 'meta')!;
    const actionId = (meta.data.actions as Array<{ id: string }>)[0]!.id;
    const cancelled = await user.agent.post(`/v1/ai/actions/${actionId}/cancel`).set('Authorization', user.auth).send({});
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('cancelled');
    const confirm = await user.agent.post(`/v1/ai/actions/${actionId}/confirm`).set('Authorization', user.auth).send({});
    expect(confirm.status).toBe(409);
    const del = await user.agent.delete(`/v1/ai/conversations/${convId}`).set('Authorization', user.auth);
    expect(del.status).toBe(204);
    const list = await user.agent.get('/v1/ai/conversations').set('Authorization', user.auth);
    expect(list.body.data).toHaveLength(0);
  });
});
