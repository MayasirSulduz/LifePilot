import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Request } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env';

export interface StorageTokenPayload {
  kind: 'upload' | 'download' | 'export';
  key: string;
  userId: string;
  exp: number;
  documentId?: string;
}

let supabaseAdmin: SupabaseClient | null = null;

function getSupabaseAdmin(): SupabaseClient {
  if (!supabaseAdmin) {
    if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
      throw new Error('Supabase storage is not configured.');
    }
    supabaseAdmin = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabaseAdmin;
}

function storageRoot(): string {
  return env.storageDir || path.resolve(process.cwd(), 'storage');
}

function safeKey(key: string): string {
  const cleaned = key.replace(/\\/g, '/').replace(/\.\./g, '').replace(/^\/+/, '');
  if (!/^[a-zA-Z0-9._/-]+$/.test(cleaned)) throw new Error('Invalid storage key.');
  return cleaned;
}

function localPath(key: string): string {
  const root = path.resolve(storageRoot());
  const target = path.resolve(root, safeKey(key));
  if (!target.startsWith(root + path.sep) && target !== root) throw new Error('Invalid storage path.');
  return target;
}

function base64Url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

export function signStorageToken(payload: StorageTokenPayload): string {
  const body = base64Url(JSON.stringify(payload));
  const signature = createHmac('sha256', env.storageSigningSecret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function verifyStorageToken(token: string | undefined, kind?: StorageTokenPayload['kind']): StorageTokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = createHmac('sha256', env.storageSigningSecret).update(body).digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as StorageTokenPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (kind && payload.kind !== kind) return null;
    return payload;
  } catch {
    return null;
  }
}

export function requestBaseUrl(req: Request): string {
  if (env.publicApiUrl) return env.publicApiUrl.replace(/\/$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

export async function createUploadTarget(req: Request, doc: { id: string; userId: string; objectKey: string }) {
  if (env.storageDriver === 'supabase') {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.storage.from(env.storageBucket).createSignedUploadUrl(doc.objectKey);
    if (error || !data) throw new Error(error?.message ?? 'Could not create upload URL');
    return { uploadUrl: data.signedUrl, method: 'PUT' as const, expiresIn: 300 };
  }
  const token = signStorageToken({
    kind: 'upload',
    key: doc.objectKey,
    userId: doc.userId,
    documentId: doc.id,
    exp: Math.floor(Date.now() / 1000) + 300,
  });
  return {
    uploadUrl: `${requestBaseUrl(req)}/v1/documents/${doc.id}/content?token=${token}`,
    method: 'PUT' as const,
    expiresIn: 300,
  };
}

export async function createDownloadTarget(
  req: Request,
  doc: { id: string; userId: string; objectKey: string },
  ttlSeconds = env.signedUrlTtlSeconds,
) {
  if (env.storageDriver === 'supabase') {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.storage.from(env.storageBucket).createSignedUrl(doc.objectKey, ttlSeconds);
    if (error || !data) throw new Error(error?.message ?? 'Could not create download URL');
    return { url: data.signedUrl, expiresIn: ttlSeconds };
  }
  const token = signStorageToken({
    kind: 'download',
    key: doc.objectKey,
    userId: doc.userId,
    documentId: doc.id,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
  return {
    url: `${requestBaseUrl(req)}/v1/documents/${doc.id}/content?token=${token}`,
    expiresIn: ttlSeconds,
  };
}

export async function createExportDownloadTarget(req: Request, ex: { id: string; userId: string; objectKey: string }) {
  if (env.storageDriver === 'supabase') {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.storage.from(env.storageBucket).createSignedUrl(ex.objectKey, 3600);
    if (error || !data) throw new Error(error?.message ?? 'Could not create export URL');
    return { url: data.signedUrl, expiresIn: 3600 };
  }
  const token = signStorageToken({
    kind: 'export',
    key: ex.objectKey,
    userId: ex.userId,
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  return { url: `${requestBaseUrl(req)}/v1/exports/${ex.id}/download?token=${token}`, expiresIn: 3600 };
}

export async function getObjectBuffer(key: string): Promise<Buffer> {
  if (env.storageDriver === 'supabase') {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.storage.from(env.storageBucket).download(key);
    if (error || !data) throw new Error(error?.message ?? 'Object not found');
    return Buffer.from(await data.arrayBuffer());
  }
  return readFile(localPath(key));
}

export async function putObjectBuffer(key: string, buffer: Buffer, contentType: string): Promise<void> {
  if (env.storageDriver === 'supabase') {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.storage.from(env.storageBucket).upload(key, buffer, { contentType, upsert: true });
    if (error) throw new Error(error.message);
    return;
  }
  const target = localPath(key);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, buffer);
}

export async function deleteObject(key: string): Promise<void> {
  if (env.storageDriver === 'supabase') {
    const supabase = getSupabaseAdmin();
    await supabase.storage.from(env.storageBucket).remove([key]);
    return;
  }
  await unlink(localPath(key)).catch(() => undefined);
}

export async function objectExists(key: string): Promise<boolean> {
  if (env.storageDriver === 'supabase') {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.storage.from(env.storageBucket).list(path.dirname(key), {
      search: path.basename(key),
    });
    return !error && Array.isArray(data) && data.length > 0;
  }
  try {
    await stat(localPath(key));
    return true;
  } catch {
    return false;
  }
}

export function allowedDocumentMime(mime: string): boolean {
  return ['application/pdf', 'image/jpeg', 'image/png'].includes(mime.toLowerCase());
}

export function sniffMime(buffer: Buffer): 'application/pdf' | 'image/jpeg' | 'image/png' | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

export function containsEicar(buffer: Buffer): boolean {
  return buffer.includes(Buffer.from('EICAR-STANDARD-ANTIVIRUS-TEST-FILE', 'ascii'));
}

export function exportContentType(type: string): string {
  return type === 'full' ? 'application/json' : 'text/csv';
}

export function exportFilename(type: string): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return type === 'full' ? `lifepilot-export-${stamp}.json` : `lifepilot-${type}-${stamp}.csv`;
}
