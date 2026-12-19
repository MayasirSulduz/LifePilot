import { Router } from 'express';
import {
  bookmarkCreateSchema,
  bookmarkUpdateSchema,
  noteCreateSchema,
  noteUpdateSchema,
  snippetCreateSchema,
  snippetUpdateSchema,
  todayInTimezone,
} from '@lifepilot/shared';
import { prisma } from '../lib/prisma';
import {
  asyncHandler,
  assertVersion,
  dataResponse,
  firstParam,
  notFound,
  pageOptions,
  paginated,
  paginationArgs,
  validate,
} from '../lib/http';
import { requireAuth } from '../lib/auth';
import { evaluateAchievements } from '../services/achievements';

export const notesRouter = Router();
notesRouter.use(requireAuth);

// ───────────────────────────── Notes ─────────────────────────────

notesRouter.get(
  '/notes',
  asyncHandler(async (req, res) => {
    const page = pageOptions(req.query as Record<string, unknown>);
    const q = firstParam(req.query.q)?.trim();
    const tag = firstParam(req.query.tag)?.trim();
    const pinned = firstParam(req.query.pinned);
    const updatedSince = firstParam(req.query.updatedSince);
    const where: Record<string, unknown> = { userId: req.user!.userId, deletedAt: null };
    if (q) where.OR = [{ title: { contains: q, mode: 'insensitive' } }, { body: { contains: q, mode: 'insensitive' } }];
    if (tag) where.tags = { has: tag };
    if (pinned === 'true') where.pinned = true;
    if (pinned === 'false') where.pinned = false;
    if (updatedSince) {
      const parsed = new Date(updatedSince);
      if (!Number.isNaN(parsed.getTime())) where.updatedAt = { gte: parsed };
    }
    const rows = await prisma.note.findMany({
      where: where as never,
      orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
      ...paginationArgs(page),
    });
    return res.json(paginated(rows, page.limit));
  }),
);

notesRouter.post(
  '/notes',
  asyncHandler(async (req, res) => {
    const body = validate(noteCreateSchema, req.body);
    const created = await prisma.note.create({
      data: { userId: req.user!.userId, title: body.title, body: body.body, tags: body.tags, pinned: body.pinned },
    });
    await evaluateAchievements(req.user!.userId, 'note_created');
    return dataResponse(res, created, 201);
  }),
);

notesRouter.get(
  '/notes/:id',
  asyncHandler(async (req, res) => {
    const note = await prisma.note.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!note) throw notFound('Note');
    return dataResponse(res, note);
  }),
);

notesRouter.patch(
  '/notes/:id',
  asyncHandler(async (req, res) => {
    const body = validate(noteUpdateSchema, req.body);
    const existing = await prisma.note.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Note');
    assertVersion(existing.version, body.expectedVersion);
    const updated = await prisma.note.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.body !== undefined ? { body: body.body } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        ...(body.pinned !== undefined ? { pinned: body.pinned } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

notesRouter.delete(
  '/notes/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.note.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Note');
    await prisma.note.update({ where: { id: existing.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Bookmarks ─────────────────────────────

notesRouter.get(
  '/bookmarks',
  asyncHandler(async (req, res) => {
    const page = pageOptions(req.query as Record<string, unknown>);
    const q = firstParam(req.query.q)?.trim();
    const tag = firstParam(req.query.tag)?.trim();
    const rows = await prisma.bookmark.findMany({
      where: {
        userId: req.user!.userId,
        deletedAt: null,
        ...(tag ? { tags: { has: tag } } : {}),
        ...(q
          ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { url: { contains: q, mode: 'insensitive' } }] }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      ...paginationArgs(page),
    });
    return res.json(paginated(rows, page.limit));
  }),
);

notesRouter.post(
  '/bookmarks',
  asyncHandler(async (req, res) => {
    const body = validate(bookmarkCreateSchema, req.body);
    const created = await prisma.bookmark.create({
      data: { userId: req.user!.userId, url: body.url, title: body.title, tags: body.tags },
    });
    return dataResponse(res, created, 201);
  }),
);

notesRouter.get(
  '/bookmarks/:id',
  asyncHandler(async (req, res) => {
    const row = await prisma.bookmark.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!row) throw notFound('Bookmark');
    return dataResponse(res, row);
  }),
);

notesRouter.patch(
  '/bookmarks/:id',
  asyncHandler(async (req, res) => {
    const body = validate(bookmarkUpdateSchema, req.body);
    const existing = await prisma.bookmark.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Bookmark');
    assertVersion(existing.version, body.expectedVersion);
    const updated = await prisma.bookmark.update({
      where: { id: existing.id },
      data: {
        ...(body.url !== undefined ? { url: body.url } : {}),
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

notesRouter.delete(
  '/bookmarks/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.bookmark.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Bookmark');
    await prisma.bookmark.update({ where: { id: existing.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Snippets ─────────────────────────────

notesRouter.get(
  '/snippets',
  asyncHandler(async (req, res) => {
    const page = pageOptions(req.query as Record<string, unknown>);
    const q = firstParam(req.query.q)?.trim();
    const language = firstParam(req.query.language)?.trim();
    const tag = firstParam(req.query.tag)?.trim();
    const rows = await prisma.snippet.findMany({
      where: {
        userId: req.user!.userId,
        deletedAt: null,
        ...(language ? { language: { equals: language, mode: 'insensitive' } } : {}),
        ...(tag ? { tags: { has: tag } } : {}),
        ...(q
          ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }, { language: { contains: q, mode: 'insensitive' } }] }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      ...paginationArgs(page),
    });
    return res.json(paginated(rows, page.limit));
  }),
);

notesRouter.post(
  '/snippets',
  asyncHandler(async (req, res) => {
    const body = validate(snippetCreateSchema, req.body);
    const created = await prisma.snippet.create({
      data: { userId: req.user!.userId, title: body.title, language: body.language, code: body.code, tags: body.tags },
    });
    return dataResponse(res, created, 201);
  }),
);

notesRouter.get(
  '/snippets/:id',
  asyncHandler(async (req, res) => {
    const row = await prisma.snippet.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!row) throw notFound('Snippet');
    return dataResponse(res, row);
  }),
);

notesRouter.patch(
  '/snippets/:id',
  asyncHandler(async (req, res) => {
    const body = validate(snippetUpdateSchema, req.body);
    const existing = await prisma.snippet.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Snippet');
    assertVersion(existing.version, body.expectedVersion);
    const updated = await prisma.snippet.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.language !== undefined ? { language: body.language } : {}),
        ...(body.code !== undefined ? { code: body.code } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, updated);
  }),
);

notesRouter.delete(
  '/snippets/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.snippet.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId, deletedAt: null } });
    if (!existing) throw notFound('Snippet');
    await prisma.snippet.update({ where: { id: existing.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

export { todayInTimezone };
