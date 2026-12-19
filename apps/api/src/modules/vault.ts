import { randomUUID } from 'node:crypto';
import express, { Router } from 'express';
import { z } from 'zod';
import { scanStatuses } from '@lifepilot/shared';
import { prisma } from '../lib/prisma';
import {
  ApiError,
  asyncHandler,
  assertVersion,
  badRequest,
  conflict,
  dataResponse,
  dateOnly,
  errorCodes,
  firstParam,
  normalizeName,
  notFound,
  pageOptions,
  paginated,
  paginationArgs,
  validate,
} from '../lib/http';
import { requireAuth, requireReauth } from '../lib/auth';
import {
  allowedDocumentMime,
  containsEicar,
  createDownloadTarget,
  createUploadTarget,
  deleteObject,
  getObjectBuffer,
  objectExists,
  putObjectBuffer,
  sniffMime,
  verifyStorageToken,
} from '../lib/storage';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SIZE = 10 * 1024 * 1024;

const uploadInitSchema = z.object({
  name: z.string().trim().min(1).max(200),
  mime: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
  size: z.number().int().positive().max(MAX_SIZE),
  categoryId: z.string().uuid().optional().nullable(),
  expiryDate: z.string().regex(DATE_RE).optional().nullable(),
});

const documentUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  categoryId: z.string().uuid().optional().nullable(),
  expiryDate: z.string().regex(DATE_RE).optional().nullable(),
  expectedVersion: z.number().int().positive(),
});

const documentCategoryCreateSchema = z.object({ name: z.string().trim().min(1).max(60) });
const documentCategoryUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  archived: z.boolean().optional(),
  expectedVersion: z.number().int().positive().optional(),
});

function extensionFor(mime: string): string {
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'image/jpeg') return 'jpg';
  return 'png';
}

// ───────────────────────────── Token-authorized content transfers ─────────────────────────────

export const vaultContentRouter = Router();

vaultContentRouter.put(
  '/documents/:id/content',
  express.raw({ type: '*/*', limit: '11mb' }),
  asyncHandler(async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : undefined;
    const payload = verifyStorageToken(token, 'upload');
    if (!payload || payload.documentId !== String(req.params.id)) {
      throw new ApiError(403, errorCodes.FORBIDDEN, 'Upload link is invalid or has expired.');
    }
    const doc = await prisma.document.findFirst({ where: { id: String(req.params.id), userId: payload.userId, deletedAt: null } });
    if (!doc) throw notFound('Document');
    let buffer: Buffer;
    if (Buffer.isBuffer(req.body)) {
      buffer = req.body;
    } else if (req.body && typeof req.body === 'object' && typeof (req.body as { base64?: unknown }).base64 === 'string') {
      buffer = Buffer.from((req.body as { base64: string }).base64, 'base64');
    } else {
      throw badRequest('Upload body is empty or not supported.');
    }
    if (buffer.length === 0) throw badRequest('The file is empty.');
    if (buffer.length > MAX_SIZE) throw badRequest('Files must be 10 MB or smaller.');
    const sniffed = sniffMime(buffer);
    if (sniffed !== doc.mime) {
      await prisma.document.update({ where: { id: doc.id }, data: { scanStatus: 'failed', version: { increment: 1 } } });
      throw badRequest('File contents do not match the declared file type.');
    }
    await putObjectBuffer(doc.objectKey, buffer, doc.mime);
    await prisma.document.update({ where: { id: doc.id }, data: { sizeBytes: buffer.length, version: { increment: 1 } } });
    return res.status(200).json({ data: { id: doc.id, sizeBytes: buffer.length, uploaded: true } });
  }),
);

vaultContentRouter.get(
  '/documents/:id/content',
  asyncHandler(async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : undefined;
    const payload = verifyStorageToken(token, 'download');
    if (!payload || payload.documentId !== String(req.params.id)) {
      throw new ApiError(403, errorCodes.FORBIDDEN, 'Download link is invalid or has expired.');
    }
    const doc = await prisma.document.findFirst({ where: { id: String(req.params.id), userId: payload.userId, deletedAt: null } });
    if (!doc) throw notFound('Document');
    if (doc.scanStatus !== 'clean') throw conflict(errorCodes.CONFLICT, 'This document is not available until its security scan completes.');
    const buffer = await getObjectBuffer(doc.objectKey);
    res.setHeader('Content-Type', doc.mime);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.name)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(buffer);
  }),
);

// ───────────────────────────── Protected vault API ─────────────────────────────

export const vaultRouter = Router();
vaultRouter.use(requireAuth);

// Document categories
vaultRouter.get(
  '/document-categories',
  asyncHandler(async (req, res) => {
    const includeArchived = req.query.includeArchived === 'true';
    const rows = await prisma.documentCategory.findMany({
      where: { userId: req.user!.userId, ...(includeArchived ? {} : { archivedAt: null }) },
      orderBy: { name: 'asc' },
    });
    return dataResponse(res, rows);
  }),
);

vaultRouter.post(
  '/document-categories',
  asyncHandler(async (req, res) => {
    const body = validate(documentCategoryCreateSchema, req.body);
    const userId = req.user!.userId;
    const normalized = normalizeName(body.name);
    const existing = await prisma.documentCategory.findUnique({ where: { userId_normalizedName: { userId, normalizedName: normalized } } });
    if (existing) {
      if (existing.archivedAt) {
        const restored = await prisma.documentCategory.update({ where: { id: existing.id }, data: { archivedAt: null, name: body.name, version: { increment: 1 } } });
        return dataResponse(res, restored, 201);
      }
      throw conflict(errorCodes.DUPLICATE, 'A document category with that name already exists.');
    }
    const created = await prisma.documentCategory.create({ data: { userId, name: body.name, normalizedName: normalized } });
    return dataResponse(res, created, 201);
  }),
);

vaultRouter.patch(
  '/document-categories/:id',
  asyncHandler(async (req, res) => {
    const body = validate(documentCategoryUpdateSchema, req.body);
    const existing = await prisma.documentCategory.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Document category');
    assertVersion(existing.version, body.expectedVersion);
    const normalized = body.name ? normalizeName(body.name) : existing.normalizedName;
    if (body.name) {
      const duplicate = await prisma.documentCategory.findFirst({ where: { userId: existing.userId, normalizedName: normalized, id: { not: existing.id } } });
      if (duplicate) throw conflict(errorCodes.DUPLICATE, 'A document category with that name already exists.');
    }
    const updated = await prisma.documentCategory.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name, normalizedName: normalized } : {}),
        ...(body.archived !== undefined ? { archivedAt: body.archived ? existing.archivedAt ?? new Date() : null } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

vaultRouter.delete(
  '/document-categories/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.documentCategory.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!existing) throw notFound('Document category');
    const count = await prisma.document.count({ where: { categoryId: existing.id, userId: existing.userId } });
    if (count > 0) {
      await prisma.documentCategory.update({ where: { id: existing.id }, data: { archivedAt: existing.archivedAt ?? new Date(), version: { increment: 1 } } });
    } else {
      await prisma.documentCategory.delete({ where: { id: existing.id } });
    }
    return res.status(204).send();
  }),
);

// Documents
vaultRouter.get(
  '/documents',
  asyncHandler(async (req, res) => {
    const page = pageOptions(req.query as Record<string, unknown>);
    const q = firstParam(req.query.q)?.trim();
    const categoryId = firstParam(req.query.categoryId);
    const scanStatus = firstParam(req.query.scanStatus);
    const rows = await prisma.document.findMany({
      where: {
        userId: req.user!.userId,
        deletedAt: null,
        ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}),
        ...(categoryId ? { categoryId } : {}),
        ...(scanStatus && (scanStatuses as readonly string[]).includes(scanStatus) ? { scanStatus } : {}),
      },
      include: { category: true },
      orderBy: { uploadedAt: 'desc' },
      ...paginationArgs(page),
    });
    return res.json(paginated(rows, page.limit));
  }),
);

vaultRouter.post(
  '/documents/upload',
  asyncHandler(async (req, res) => {
    const body = validate(uploadInitSchema, req.body);
    const userId = req.user!.userId;
    if (!allowedDocumentMime(body.mime)) throw badRequest('Only PDF, JPEG and PNG files are allowed.');
    if (body.categoryId) {
      const category = await prisma.documentCategory.findFirst({ where: { id: body.categoryId, userId } });
      if (!category) throw badRequest('Document category was not found.', { categoryId: ['Category not found'] });
    }
    const id = randomUUID();
    const objectKey = `vault/${userId}/${id}.${extensionFor(body.mime)}`;
    const doc = await prisma.document.create({
      data: {
        id,
        userId,
        name: body.name,
        mime: body.mime,
        sizeBytes: body.size,
        objectKey,
        categoryId: body.categoryId ?? null,
        expiryDate: body.expiryDate ? dateOnly(body.expiryDate) : null,
        scanStatus: 'pending',
      },
    });
    const target = await createUploadTarget(req, { id: doc.id, userId, objectKey });
    return res.status(201).json({
      data: {
        document: doc,
        uploadUrl: target.uploadUrl,
        method: target.method,
        expiresIn: target.expiresIn,
      },
    });
  }),
);

vaultRouter.post(
  '/documents/:id/complete',
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!doc) throw notFound('Document');
    if (doc.scanStatus === 'clean') return dataResponse(res, { documentId: doc.id, scanStatus: doc.scanStatus }, 200);
    const exists = await objectExists(doc.objectKey);
    if (!exists) throw badRequest('The file upload has not finished yet.');
    const job = await prisma.job.upsert({
      where: { dedupeKey: `scan_document:${doc.id}` },
      create: { type: 'scan_document', dedupeKey: `scan_document:${doc.id}`, payload: { documentId: doc.id }, runAt: new Date() },
      update: {},
    });
    return dataResponse(res, { documentId: doc.id, scanStatus: doc.scanStatus, jobId: job.id }, 202);
  }),
);

vaultRouter.get(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null }, include: { category: true } });
    if (!doc) throw notFound('Document');
    return dataResponse(res, doc);
  }),
);

vaultRouter.patch(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const body = validate(documentUpdateSchema, req.body);
    const userId = req.user!.userId;
    const existing = await prisma.document.findFirst({ where: { id: String(req.params.id), userId, deletedAt: null } });
    if (!existing) throw notFound('Document');
    assertVersion(existing.version, body.expectedVersion);
    if (body.categoryId) {
      const category = await prisma.documentCategory.findFirst({ where: { id: body.categoryId, userId } });
      if (!category) throw badRequest('Document category was not found.', { categoryId: ['Category not found'] });
    }
    const updated = await prisma.document.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}),
        ...(body.expiryDate !== undefined ? { expiryDate: body.expiryDate ? dateOnly(body.expiryDate) : null } : {}),
        version: { increment: 1 },
      },
      include: { category: true },
    });
    return dataResponse(res, updated);
  }),
);

vaultRouter.post(
  '/documents/:id/download-url',
  requireReauth,
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!doc) throw notFound('Document');
    if (doc.scanStatus !== 'clean') throw conflict(errorCodes.CONFLICT, 'This document is not available until its security scan completes.');
    const target = await createDownloadTarget(req, { id: doc.id, userId: doc.userId, objectKey: doc.objectKey });
    return dataResponse(res, { ...target, mime: doc.mime, name: doc.name });
  }),
);

vaultRouter.delete(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!doc) throw notFound('Document');
    await prisma.document.update({ where: { id: doc.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    await deleteObject(doc.objectKey).catch(() => undefined);
    return res.status(204).send();
  }),
);

export async function scanDocument(documentId: string) {
  const doc = await prisma.document.findUnique({ where: { id: documentId } });
  if (!doc || doc.deletedAt) return;
  try {
    const buffer = await getObjectBuffer(doc.objectKey);
    const sniffed = sniffMime(buffer);
    if (containsEicar(buffer) || sniffed !== doc.mime) {
      await prisma.document.update({ where: { id: doc.id }, data: { scanStatus: 'infected', scannedAt: new Date(), version: { increment: 1 } } });
      await deleteObject(doc.objectKey).catch(() => undefined);
      return;
    }
    await prisma.document.update({ where: { id: doc.id }, data: { scanStatus: 'clean', scannedAt: new Date(), version: { increment: 1 } } });
  } catch {
    await prisma.document.update({ where: { id: doc.id }, data: { scanStatus: 'failed', scannedAt: new Date(), version: { increment: 1 } } });
  }
}
