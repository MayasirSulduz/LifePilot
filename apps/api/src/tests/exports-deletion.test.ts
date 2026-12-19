import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../app';
import { runWorkerOnce } from '../lib/worker';
import { purgeAccount } from '../services/purge';
import { prisma } from '../lib/prisma';
import { login } from './setup';

describe('exports and account deletion', () => {
  it('requires re-auth for exports, generates a downloadable JSON, and expires links after 7 days', async () => {
    const user = await login(app);
    await user.agent.post('/v1/tasks').set('Authorization', user.auth).send({ title: 'Export me' });
    await user.agent.post('/v1/notes').set('Authorization', user.auth).send({ title: 'My note', body: 'Remember the milk' });

    const noReauth = await user.agent.post('/v1/exports').set('Authorization', user.auth).send({ type: 'full' });
    expect(noReauth.status).toBe(403);
    expect(noReauth.body.error.code).toBe('REAUTH_REQUIRED');

    const created = await user.agent.post('/v1/exports').set('Authorization', user.auth).set('X-Reauth', 'true').send({ type: 'full' });
    expect(created.status).toBe(202);
    const exportId = created.body.data.id;

    const beforeRun = await user.agent.get(`/v1/exports/${exportId}`).set('Authorization', user.auth).set('X-Reauth', 'true');
    expect(beforeRun.status).toBe(200);
    expect(beforeRun.body.data.status).toBe('queued');

    await runWorkerOnce();
    const ready = await user.agent.get(`/v1/exports/${exportId}`).set('Authorization', user.auth).set('X-Reauth', 'true');
    expect(ready.status).toBe(200);
    expect(ready.body.data.status).toBe('ready');
    expect(ready.body.data.downloadUrl).toBeTruthy();
    const expiresAt = new Date(ready.body.data.expiresAt).getTime();
    expect(expiresAt - Date.now()).toBeGreaterThan(6.5 * 24 * 60 * 60 * 1000);

    const url = new URL(ready.body.data.downloadUrl);
    const download = await request(app).get(`${url.pathname}${url.search}`);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toContain('application/json');
    expect(download.text).toContain('Export me');
    expect(download.text).toContain('Remember the milk');

    const other = await login(app, 'Other');
    const peek = await other.agent.get(`/v1/exports/${exportId}`).set('Authorization', other.auth).set('X-Reauth', 'true');
    expect(peek.status).toBe(404);

    // Simulate expiry
    await prisma.export.update({ where: { id: exportId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expiredLink = await request(app).get(`${url.pathname}${url.search}`);
    expect(expiredLink.status).toBe(410);
    const expiredStatus = await user.agent.get(`/v1/exports/${exportId}`).set('Authorization', user.auth).set('X-Reauth', 'true');
    expect(expiredStatus.body.data.status).toBe('expired');
  });

  it('generates filtered CSV export', async () => {
    const user = await login(app);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const categories = (await user.agent.get('/v1/categories').set('Authorization', user.auth)).body.data;
    const food = categories.find((c: { name: string; type: string }) => c.name === 'Food & Dining' && c.type === 'expense');
    await user.agent.post('/v1/transactions').set('Authorization', user.auth).send({ type: 'expense', amount: 250.5, categoryId: food.id, occurredOn: today, note: 'Chai, snacks' });
    const created = await user.agent.post('/v1/exports').set('Authorization', user.auth).set('X-Reauth', 'true').send({ type: 'transactions_csv', filters: { from: today, to: today } });
    expect(created.status).toBe(202);
    await runWorkerOnce();
    const ready = await user.agent.get(`/v1/exports/${created.body.data.id}`).set('Authorization', user.auth).set('X-Reauth', 'true');
    const url = new URL(ready.body.data.downloadUrl);
    const csv = await request(app).get(`${url.pathname}${url.search}`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('"Chai, snacks"');
    expect(csv.text).toContain('250.50');
  });

  it('deletes an account immediately (requiring re-auth), blocks access and schedules a 30-day purge', async () => {
    const user = await login(app);
    await user.agent.post('/v1/tasks').set('Authorization', user.auth).send({ title: 'Temporary task' });
    const noReauth = await user.agent.delete('/v1/account').set('Authorization', user.auth);
    expect(noReauth.status).toBe(403);

    const deleted = await user.agent.delete('/v1/account').set('Authorization', user.auth).set('X-Reauth', 'true').send({ confirmation: 'DELETE', reason: 'testing' });
    expect(deleted.status).toBe(204);

    const blocked = await user.agent.get('/v1/tasks').set('Authorization', user.auth);
    expect(blocked.status).toBe(401);
    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId: user.userId } });
    expect(profile.accountStatus).toBe('pending_deletion');
    expect(profile.deletionRequestedAt).toBeTruthy();

    const job = await prisma.job.findUniqueOrThrow({ where: { dedupeKey: `purge_account:${user.userId}` } });
    expect(job.type).toBe('purge_account');
    expect(job.runAt.getTime() - Date.now()).toBeGreaterThan(29 * 24 * 60 * 60 * 1000);

    // Execute the scheduled purge directly to verify all user rows are removed.
    await purgeAccount(user.userId);
    expect(await prisma.profile.findUnique({ where: { userId: user.userId } })).toBeNull();
    expect(await prisma.task.count({ where: { userId: user.userId } })).toBe(0);
    expect(await prisma.preference.findUnique({ where: { userId: user.userId } })).toBeNull();
  });
});
