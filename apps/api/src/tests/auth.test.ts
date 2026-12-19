import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../app';
import { login } from './setup';

describe('authentication and ownership', () => {
  it('rejects unauthenticated API calls and serves health publicly', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const denied = await request(app).get('/v1/tasks');
    expect(denied.status).toBe(401);
    expect(denied.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('logs in a development user and returns session with scoped feature flags', async () => {
    const user = await login(app, 'Asha');
    const session = await user.agent.get('/v1/auth/session').set('Authorization', user.auth);
    expect(session.status).toBe(200);
    expect(session.body.data.profile.displayName).toBe('Asha');
    expect(session.body.data.profile.currency).toBe('INR');
    expect(session.body.data.featureFlags).toMatchObject({ together: true, voice: true, ai: true, vault: true });

    const ai = await user.agent.get('/v1/ai/preferences').set('Authorization', user.auth);
    expect(ai.status).toBe(200);
    expect(ai.body.data.consent).toBe(false);
    expect(ai.body.data.availableScopes).not.toContain('vault');
  });

  it('returns 401 for malformed or unknown tokens', async () => {
    const bad = await request(app).get('/v1/tasks').set('Authorization', 'Bearer dev:not-a-uuid');
    expect(bad.status).toBe(401);
    const missing = await request(app).get('/v1/profile');
    expect(missing.status).toBe(401);
  });

  it('prevents one user from reading or mutating another user\'s records', async () => {
    const alice = await login(app, 'Alice');
    const bob = await login(app, 'Bob');
    const created = await alice.agent.post('/v1/tasks').set('Authorization', alice.auth).send({ title: 'Alice private task' });
    expect(created.status).toBe(201);
    const taskId = created.body.data.id;

    const bobGet = await bob.agent.get(`/v1/tasks/${taskId}`).set('Authorization', bob.auth);
    expect(bobGet.status).toBe(404);
    const bobPatch = await bob.agent.patch(`/v1/tasks/${taskId}`).set('Authorization', bob.auth).send({ title: 'Hacked', expectedVersion: 1 });
    expect(bobPatch.status).toBe(404);
    const bobDelete = await bob.agent.delete(`/v1/tasks/${taskId}`).set('Authorization', bob.auth);
    expect(bobDelete.status).toBe(404);

    const aliceGet = await alice.agent.get(`/v1/tasks/${taskId}`).set('Authorization', alice.auth);
    expect(aliceGet.status).toBe(200);
    expect(aliceGet.body.data.title).toBe('Alice private task');

    const bobList = await bob.agent.get('/v1/tasks').set('Authorization', bob.auth);
    expect(bobList.status).toBe(200);
    expect(bobList.body.data).toHaveLength(0);
  });

  it('logs out idempotently', async () => {
    const user = await login(app);
    const res = await user.agent.post('/v1/auth/logout').set('Authorization', user.auth);
    expect(res.status).toBe(204);
  });
});
