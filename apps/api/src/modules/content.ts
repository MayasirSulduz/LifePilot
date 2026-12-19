import { Router } from 'express';
import { feedbackSchema } from '@lifepilot/shared';
import { prisma } from '../lib/prisma';
import { asyncHandler, dataResponse, firstParam, notFound, randomTicket, validate } from '../lib/http';
import { requireAuth } from '../lib/auth';
import { ensureStaticContent } from '../services/staticContent';

export const contentPublicRouter = Router();

contentPublicRouter.get(
  '/legal/:documentKey',
  asyncHandler(async (req, res) => {
    const key = String(req.params.documentKey);
    if (!['privacy', 'terms'].includes(key)) throw notFound('Legal document');
    await ensureStaticContent();
    const doc = await prisma.legalDocument.findFirst({
      where: { documentKey: key, active: true },
      orderBy: { publishedAt: 'desc' },
    });
    if (!doc) throw notFound('Legal document');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return dataResponse(res, {
      documentKey: doc.documentKey,
      version: doc.version,
      title: doc.title,
      body: doc.body,
      effectiveDate: doc.effectiveDate.toISOString().slice(0, 10),
    });
  }),
);

contentPublicRouter.get(
  '/help',
  asyncHandler(async (req, res) => {
    await ensureStaticContent();
    const q = firstParam(req.query.q)?.trim();
    const articles = await prisma.helpArticle.findMany({
      where: {
        active: true,
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: 'insensitive' } },
                { body: { contains: q, mode: 'insensitive' } },
                { keywords: { has: q.toLowerCase() } },
              ],
            }
          : {}),
      },
      orderBy: { title: 'asc' },
      select: { slug: true, title: true, body: true, keywords: true, version: true, updatedAt: true },
    });
    return dataResponse(res, articles);
  }),
);

contentPublicRouter.get(
  '/help/articles/:slug',
  asyncHandler(async (req, res) => {
    await ensureStaticContent();
    const article = await prisma.helpArticle.findFirst({ where: { slug: String(req.params.slug), active: true } });
    if (!article) throw notFound('Help article');
    return dataResponse(res, article);
  }),
);

export const contentProtectedRouter = Router();
contentProtectedRouter.use(requireAuth);

contentProtectedRouter.post(
  '/feedback',
  asyncHandler(async (req, res) => {
    const body = validate(feedbackSchema, req.body);
    const feedback = await prisma.feedback.create({
      data: {
        userId: req.user!.userId,
        category: body.category,
        message: body.message,
        contactEmail: body.contactEmail ?? req.user!.email ?? null,
        attachmentKey: body.attachmentKey ?? null,
        ticketRef: randomTicket('LP'),
        platform: req.headers['x-platform'] ? String(req.headers['x-platform']) : 'android',
        appVersion: req.headers['x-app-version'] ? String(req.headers['x-app-version']) : null,
      },
    });
    return dataResponse(res, { id: feedback.id, ticketRef: feedback.ticketRef, status: feedback.status, createdAt: feedback.createdAt }, 201);
  }),
);

contentProtectedRouter.get(
  '/feedback',
  asyncHandler(async (req, res) => {
    const rows = await prisma.feedback.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return dataResponse(res, rows);
  }),
);
