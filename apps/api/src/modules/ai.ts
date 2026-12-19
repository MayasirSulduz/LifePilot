import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { aiActionConfirmSchema, aiMessageSchema, aiPreferencesSchema, errorCodes } from '@lifepilot/shared';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import {
  ApiError,
  asyncHandler,
  assertVersion,
  badRequest,
  conflict,
  dataResponse,
  firstParam,
  notFound,
  pageOptions,
  paginationArgs,
  serialize,
  validate,
} from '../lib/http';
import { requireAuth } from '../lib/auth';
import { AI_SCOPES, AI_WRITE_ALLOWLIST, executeAiAction, generateAiReply, type AiScope, type ProposedAction } from '../services/ai';
import { evaluateAchievements } from '../services/achievements';

export const aiRouter = Router();
aiRouter.use(requireAuth);

const conversationCreateSchema = z.object({ title: z.string().trim().min(1).max(160).optional() });
const conversationUpdateSchema = z.object({ title: z.string().trim().min(1).max(160) });

async function getConversation(userId: string, id: string) {
  const conversation = await prisma.aiConversation.findFirst({ where: { id, userId, deletedAt: null } });
  if (!conversation) throw notFound('Conversation');
  return conversation;
}

aiRouter.get(
  '/ai/preferences',
  asyncHandler(async (req, res) => {
    const prefs = await prisma.aiPreference.findUniqueOrThrow({ where: { userId: req.user!.userId } });
    return dataResponse(res, { ...prefs, availableScopes: AI_SCOPES, writeAllowlist: Array.from(AI_WRITE_ALLOWLIST) });
  }),
);

aiRouter.patch(
  '/ai/preferences',
  asyncHandler(async (req, res) => {
    const body = validate(aiPreferencesSchema, req.body);
    const userId = req.user!.userId;
    const current = await prisma.aiPreference.findUniqueOrThrow({ where: { userId } });
    assertVersion(current.version, (req.body as { expectedVersion?: number }).expectedVersion);
    const cleanedScopes = body.scopes ? body.scopes.filter((s) => (AI_SCOPES as readonly string[]).includes(s)) : undefined;
    const updated = await prisma.aiPreference.update({
      where: { userId },
      data: {
        ...(body.consent !== undefined ? { consent: body.consent, consentAt: body.consent ? current.consentAt ?? new Date() : null } : {}),
        ...(cleanedScopes !== undefined ? { scopes: cleanedScopes } : {}),
        ...(body.historyRetentionDays !== undefined ? { historyRetentionDays: body.historyRetentionDays } : {}),
        version: { increment: 1 },
      },
    });
    return dataResponse(res, { ...updated, availableScopes: AI_SCOPES, writeAllowlist: Array.from(AI_WRITE_ALLOWLIST) });
  }),
);

aiRouter.get(
  '/ai/conversations',
  asyncHandler(async (req, res) => {
    const page = pageOptions(req.query as Record<string, unknown>);
    const q = firstParam(req.query.q)?.trim();
    const rows = await prisma.aiConversation.findMany({
      where: {
        userId: req.user!.userId,
        deletedAt: null,
        ...(q ? { title: { contains: q, mode: 'insensitive' } } : {}),
      },
      orderBy: [{ lastMessageAt: 'desc' }, { createdAt: 'desc' }],
      ...paginationArgs(page),
      include: { _count: { select: { messages: true } } },
    });
    const hasMore = rows.length > page.limit;
    const data = (hasMore ? rows.slice(0, page.limit) : rows).map(serialize);
    return res.json({ data, nextCursor: hasMore ? (data[data.length - 1] as { id: string } | undefined)?.id ?? null : null });
  }),
);

aiRouter.post(
  '/ai/conversations',
  asyncHandler(async (req, res) => {
    const body = validate(conversationCreateSchema, req.body ?? {});
    const created = await prisma.aiConversation.create({
      data: { userId: req.user!.userId, title: body.title ?? 'New conversation' },
    });
    return dataResponse(res, created, 201);
  }),
);

aiRouter.get(
  '/ai/conversations/:id',
  asyncHandler(async (req, res) => {
    const conversation = await getConversation(req.user!.userId, String(req.params.id));
    const [messages, actions] = await Promise.all([
      prisma.aiMessage.findMany({ where: { userId: req.user!.userId, conversationId: conversation.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      prisma.aiAction.findMany({ where: { userId: req.user!.userId, conversationId: conversation.id }, orderBy: { createdAt: 'desc' } }),
    ]);
    return dataResponse(res, { ...conversation, messages, actions });
  }),
);

aiRouter.patch(
  '/ai/conversations/:id',
  asyncHandler(async (req, res) => {
    const body = validate(conversationUpdateSchema, req.body);
    const conversation = await getConversation(req.user!.userId, String(req.params.id));
    const updated = await prisma.aiConversation.update({ where: { id: conversation.id }, data: { title: body.title, version: { increment: 1 } } });
    return dataResponse(res, updated);
  }),
);

aiRouter.delete(
  '/ai/conversations/:id',
  asyncHandler(async (req, res) => {
    const conversation = await getConversation(req.user!.userId, String(req.params.id));
    await prisma.aiConversation.update({ where: { id: conversation.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    return res.status(204).send();
  }),
);

aiRouter.get(
  '/ai/conversations/:id/messages',
  asyncHandler(async (req, res) => {
    const conversation = await getConversation(req.user!.userId, String(req.params.id));
    const page = pageOptions(req.query as Record<string, unknown>);
    const rows = await prisma.aiMessage.findMany({
      where: { userId: req.user!.userId, conversationId: conversation.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      ...paginationArgs(page),
    });
    const hasMore = rows.length > page.limit;
    const data = (hasMore ? rows.slice(0, page.limit) : rows).map(serialize);
    return res.json({ data, nextCursor: hasMore ? (data[data.length - 1] as { id: string } | undefined)?.id ?? null : null });
  }),
);

aiRouter.post(
  '/ai/conversations/:id/messages',
  asyncHandler(async (req, res) => {
    const body = validate(aiMessageSchema, req.body);
    const userId = req.user!.userId;
    const conversation = await getConversation(userId, String(req.params.id));
    const [prefs, profile] = await Promise.all([
      prisma.aiPreference.findUniqueOrThrow({ where: { userId } }),
      prisma.profile.findUniqueOrThrow({ where: { userId } }),
    ]);
    if (!prefs.consent) throw new ApiError(403, errorCodes.FORBIDDEN, 'Enable AI consent in AI preferences before chatting.');
    const allowedScopes = prefs.scopes.filter((s): s is AiScope => (AI_SCOPES as readonly string[]).includes(s));
    if (allowedScopes.length === 0) throw badRequest('Choose at least one module for the assistant to use.');
    const requested = body.scopes?.filter((s): s is AiScope => (AI_SCOPES as readonly string[]).includes(s));
    const scopes = requested && requested.length > 0 ? requested.filter((s) => allowedScopes.includes(s)) : allowedScopes;
    if (scopes.length === 0) throw new ApiError(403, errorCodes.FORBIDDEN, 'None of the requested modules are enabled for AI.');

    // Quotas: daily request count and approximate monthly tokens.
    const dayAgo = new Date(Date.now() - 86400000);
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const [dailyRequests, monthlyChars] = await Promise.all([
      prisma.aiMessage.count({ where: { userId, role: 'user', createdAt: { gte: dayAgo } } }),
      prisma.$queryRaw<Array<{ chars: bigint | number }>>`SELECT COALESCE(SUM(LENGTH(content)), 0) AS chars FROM ai_messages WHERE "userId" = ${userId}::uuid AND "createdAt" >= ${monthStart}`,
    ]);
    if (dailyRequests >= env.aiDailyRequestLimit) {
      throw new ApiError(429, errorCodes.QUOTA_EXCEEDED, `You have reached today's AI limit (${env.aiDailyRequestLimit} requests). Try again tomorrow.`);
    }
    const estimatedTokens = Math.ceil(Number(monthlyChars[0]?.chars ?? 0) / 4);
    if (estimatedTokens >= env.aiMonthlyTokenLimit) {
      throw new ApiError(429, errorCodes.QUOTA_EXCEEDED, 'You have reached this month’s AI usage allowance.');
    }

    const isFirst = conversation.title === 'New conversation';
    const now = new Date();
    const userMessage = await prisma.aiMessage.create({
      data: { userId, conversationId: conversation.id, role: 'user', content: body.message },
    });

    let aiReply;
    try {
      aiReply = await generateAiReply(userId, body.message, scopes, profile.timezone);
    } catch {
      await prisma.aiMessage.update({ where: { id: userMessage.id }, data: { status: 'failed' } });
      throw new ApiError(503, errorCodes.AI_NOT_CONFIGURED, 'The AI service is unavailable right now. Please try again shortly.');
    }

    const validActions = aiReply.proposedActions.filter((a: ProposedAction) => AI_WRITE_ALLOWLIST.has(a.actionType)).slice(0, 3);
    const safeSources = aiReply.sources.slice(0, 10);
    const assistantMessage = await prisma.$transaction(async (tx) => {
      const message = await tx.aiMessage.create({
        data: {
          userId,
          conversationId: conversation.id,
          role: 'assistant',
          content: aiReply.reply,
          sourceIds: safeSources as unknown as Prisma.InputJsonValue,
        },
      });
      for (const action of validActions) {
        await tx.aiAction.create({
          data: {
            userId,
            conversationId: conversation.id,
            messageId: message.id,
            actionType: action.actionType,
            payload: action.payload as unknown as Prisma.InputJsonValue,
            status: 'proposed',
            expiresAt: new Date(Date.now() + 15 * 60 * 1000),
          },
        });
      }
      await tx.aiConversation.update({
        where: { id: conversation.id },
        data: {
          ...(isFirst ? { title: body.message.replace(/\s+/g, ' ').slice(0, 60) || 'New conversation' } : {}),
          lastMessageAt: now,
          version: { increment: 1 },
        },
      });
      return message;
    });
    const actions = await prisma.aiAction.findMany({
      where: { userId, conversationId: conversation.id, messageId: assistantMessage.id },
      orderBy: { createdAt: 'asc' },
    });
    await evaluateAchievements(userId, 'ai_message_sent');

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(serialize(data))}\n\n`);
    };
    send('meta', {
      conversationId: conversation.id,
      userMessageId: userMessage.id,
      assistantMessageId: assistantMessage.id,
      sources: safeSources,
      actions,
    });
    const words = aiReply.reply.match(/\S+\s*/g) ?? [aiReply.reply];
    let buffer = '';
    for (let i = 0; i < words.length; i += 1) {
      buffer += words[i];
      if (buffer.length >= 32 || i === words.length - 1) {
        send('delta', { text: buffer });
        buffer = '';
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
    send('done', { messageId: assistantMessage.id, actions });
    res.end();
  }),
);

aiRouter.post(
  '/ai/actions/:id/confirm',
  asyncHandler(async (req, res) => {
    const body = validate(aiActionConfirmSchema, req.body ?? {});
    const userId = req.user!.userId;
    const action = await prisma.aiAction.findFirst({ where: { id: String(req.params.id), userId } });
    if (!action) throw notFound('AI action');
    assertVersion(action.version, body.expectedVersion);
    if (action.status === 'executed') return dataResponse(res, action);
    if (action.status !== 'proposed') throw conflict(errorCodes.CONFLICT, `This action is already ${action.status}.`);
    if (action.expiresAt.getTime() < Date.now()) {
      const expired = await prisma.aiAction.update({ where: { id: action.id }, data: { status: 'expired', version: { increment: 1 } } });
      return dataResponse(res, expired, 409);
    }
    try {
      const result = await executeAiAction(action);
      const updated = await prisma.aiAction.update({
        where: { id: action.id },
        data: { status: 'executed', confirmedAt: new Date(), executedAt: new Date(), result: result as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
      });
      return dataResponse(res, updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Action failed.';
      await prisma.aiAction.update({
        where: { id: action.id },
        data: { status: 'failed', result: { error: message } as Prisma.InputJsonValue, version: { increment: 1 } },
      });
      throw badRequest(message);
    }
  }),
);

aiRouter.post(
  '/ai/actions/:id/cancel',
  asyncHandler(async (req, res) => {
    const action = await prisma.aiAction.findFirst({ where: { id: String(req.params.id), userId: req.user!.userId } });
    if (!action) throw notFound('AI action');
    if (action.status !== 'proposed') throw conflict(errorCodes.CONFLICT, `This action is already ${action.status}.`);
    const updated = await prisma.aiAction.update({ where: { id: action.id }, data: { status: 'cancelled', version: { increment: 1 } } });
    return dataResponse(res, updated);
  }),
);
