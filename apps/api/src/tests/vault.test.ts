import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../app';
import { runWorkerOnce } from '../lib/worker';
import { prisma } from '../lib/prisma';
import { login } from './setup';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'utf8');

async function uploadDocument(user: Awaited<ReturnType<typeof login>>, name: string, buffer = PDF, mime = 'application/pdf') {
  const init = await user.agent.post('/v1/documents/upload').set('Authorization', user.auth).send({ name, mime, size: buffer.length });
  expect(init.status).toBe(201);
  const { document, uploadUrl } = init.body.data as { document: { id: string }; uploadUrl: string };
  const token = new URL(uploadUrl).searchParams.get('token');
  const put = await request(app).put(`/v1/documents/${document.id}/content?token=${token}`).set('Content-Type', mime).send(buffer);
  expect(put.status).toBe(200);
  const complete = await user.agent.post(`/v1/documents/${document.id}/complete`).set('Authorization', user.auth);
  expect(complete.status).toBe(202);
  return document.id;
}

describe('digital vault: locking, scanning and re-authentication', () => {
  it('uploads, scans, requires re-auth for download links, then downloads via a short-lived token', async () => {
    const user = await login(app);
    const docId = await uploadDocument(user, 'Aadhaar card.pdf');

    const pendingDownload = await user.agent.post(`/v1/documents/${docId}/download-url`).set('Authorization', user.auth).set('X-Reauth', 'true');
    expect(pendingDownload.status).toBe(409);

    await runWorkerOnce();
    const scanned = await user.agent.get(`/v1/documents/${docId}`).set('Authorization', user.auth);
    expect(scanned.status).toBe(200);
    expect(scanned.body.data.scanStatus).toBe('clean');

    const noReauth = await user.agent.post(`/v1/documents/${docId}/download-url`).set('Authorization', user.auth);
    expect(noReauth.status).toBe(403);
    expect(noReauth.body.error.code).toBe('REAUTH_REQUIRED');

    const link = await user.agent.post(`/v1/documents/${docId}/download-url`).set('Authorization', user.auth).set('X-Reauth', 'true');
    expect(link.status).toBe(200);
    const url = new URL(link.body.data.url);
    expect(link.body.data.expiresIn).toBeGreaterThan(0);

    const download = await request(app).get(`${url.pathname}${url.search}`);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toContain('application/pdf');
    expect(download.headers['cache-control']).toContain('no-store');
    expect(Buffer.from(download.body).equals(PDF)).toBe(true);

    const tampered = await request(app).get(`${url.pathname}${url.search.replace(/token=[^&]+/, 'token=bad')}`);
    expect(tampered.status).toBe(403);

    const other = await login(app, 'Other');
    const otherDownload = await other.agent.post(`/v1/documents/${docId}/download-url`).set('Authorization', other.auth).set('X-Reauth', 'true');
    expect(otherDownload.status).toBe(404);
  });

  it('rejects declared type mismatches and flags EICAR test content as infected without allowing download', async () => {
    const user = await login(app);
    const init = await user.agent.post('/v1/documents/upload').set('Authorization', user.auth).send({ name: 'Fake PDF', mime: 'application/pdf', size: 64 });
    expect(init.status).toBe(201);
    const { document, uploadUrl } = init.body.data;
    const token = new URL(uploadUrl).searchParams.get('token');
    const wrong = await request(app).put(`/v1/documents/${document.id}/content?token=${token}`).set('Content-Type', 'application/pdf').send(Buffer.from('not a pdf at all'));
    expect(wrong.status).toBe(400);
    const failedDoc = await prisma.document.findUniqueOrThrow({ where: { id: document.id } });
    expect(failedDoc.scanStatus).toBe('failed');

    const evil = Buffer.concat([PDF, Buffer.from('\nEICAR-STANDARD-ANTIVIRUS-TEST-FILE\n')]);
    const evilId = await uploadDocument(user, 'Evil.pdf', evil);
    await runWorkerOnce();
    const evilDoc = await prisma.document.findUniqueOrThrow({ where: { id: evilId } });
    expect(evilDoc.scanStatus).toBe('infected');
    const link = await user.agent.post(`/v1/documents/${evilId}/download-url`).set('Authorization', user.auth).set('X-Reauth', 'true');
    expect(link.status).toBe(409);
  });

  it('keeps documents private from the AI context builder by construction', async () => {
    const user = await login(app);
    await uploadDocument(user, 'TOP-SECRET-PASSPORT.pdf');
    await user.agent.patch('/v1/ai/preferences').set('Authorization', user.auth).send({ consent: true, scopes: ['tasks', 'notes', 'reminders', 'habits', 'finance', 'goals', 'learning'] });
    const invalid = await user.agent.patch('/v1/ai/preferences').set('Authorization', user.auth).send({ scopes: ['tasks', 'vault'] });
    expect(invalid.status).toBe(400);
    const { buildAiContext, AI_SCOPES } = await import('../services/ai');
    const context = await buildAiContext(user.userId, [...AI_SCOPES], 'Asia/Kolkata');
    expect(context.text).not.toContain('TOP-SECRET-PASSPORT');
    expect(context.text).not.toContain('documents');
    expect(context.text.toLowerCase()).not.toContain('vault/');
  });
});
