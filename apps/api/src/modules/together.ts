import { randomBytes, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { addDays, blockCreateSchema, friendRequestCreateSchema, friendRequestUpdateSchema, reactionCreateSchema, referralRedeemSchema, reportCreateSchema, sharedGoalContributionSchema, sharedGoalCreateSchema, sharedGoalUpdateSchema, sharedHabitCheckinSchema, sharedHabitCreateSchema, sharedHabitUpdateSchema, sharedReminderCreateSchema, sharedReminderUpdateSchema, sharedTaskCreateSchema, sharedTaskUpdateSchema, spaceCreateSchema, spacePreferencesSchema, spaceUpdateSchema, todayInTimezone } from '@lifepilot/shared';
import { prisma } from '../lib/prisma';
import {
  asyncHandler,
  assertVersion,
  badRequest,
  conflict,
  dataResponse,
  dateOnly,
  errorCodes,
  firstParam,
  forbidden,
  notFound,
  validate,
} from '../lib/http';
import { requireAuth } from '../lib/auth';
import { evaluateAchievements } from '../services/achievements';
import { nextReminderFromRecurrence } from '../services/recurrence';
import { isScheduledOn, type Recurrence } from '@lifepilot/shared';
import { localDateInTimezone } from '../lib/time';

export const togetherRouter = Router();
togetherRouter.use(requireAuth);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function pairKey(a: string, b: string) {
  return [a, b].sort().join(':');
}

async function getUserNames(ids: string[]) {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) return new Map<string, { displayName: string; avatarKey: string | null }>();
  const profiles = await prisma.profile.findMany({ where: { userId: { in: unique } }, select: { userId: true, displayName: true, avatarKey: true } });
  return new Map(profiles.map((p) => [p.userId, { displayName: p.displayName, avatarKey: p.avatarKey }]));
}

async function getMyCode(userId: string): Promise<string> {
  const existing = await prisma.referralCode.findUnique({ where: { userId } });
  if (existing && !existing.revokedAt) return existing.code;
  for (let i = 0; i < 8; i += 1) {
    const code = `LP${randomBytes(3).toString('hex').toUpperCase()}`;
    const taken = await prisma.referralCode.findUnique({ where: { code } });
    if (taken) continue;
    if (existing) {
      const updated = await prisma.referralCode.update({ where: { userId }, data: { code, revokedAt: null, createdAt: new Date() } });
      return updated.code;
    }
    const created = await prisma.referralCode.create({ data: { userId, code } });
    return created.code;
  }
  throw new Error('Unable to create referral code.');
}

async function areBlocked(a: string, b: string) {
  return Boolean(
    await prisma.block.findFirst({
      where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] },
    }),
  );
}

async function notifyMembers(
  db: Prisma.TransactionClient | typeof prisma,
  spaceId: string,
  actorId: string,
  input: { type: string; title: string; body: string; targetType?: string; targetId?: string; data?: Record<string, unknown> },
) {
  const members = await db.spaceMember.findMany({ where: { spaceId, status: 'active', userId: { not: actorId } } });
  if (members.length === 0) return;
  await db.notification.createMany({
    data: members.map((m) => ({
      userId: m.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      targetType: input.targetType ?? 'space',
      targetId: input.targetId ?? spaceId,
      data: (input.data ?? { spaceId }) as Prisma.InputJsonValue,
    })),
  });
}

async function logActivity(
  db: Prisma.TransactionClient | typeof prisma,
  spaceId: string,
  actorId: string,
  eventType: string,
  resourceType: string,
  resourceId?: string | null,
  metadata?: Record<string, unknown>,
) {
  return db.sharedActivity.create({
    data: { spaceId, actorId, eventType, resourceType, resourceId: resourceId ?? null, metadata: metadata as Prisma.InputJsonValue | undefined },
  });
}

async function requireMember(spaceId: string, userId: string) {
  const member = await prisma.spaceMember.findUnique({ where: { spaceId_userId: { spaceId, userId } }, include: { space: true } });
  if (!member || member.status !== 'active' || member.space.archivedAt) throw notFound('Space');
  return member;
}

async function activeSpaceMembers(spaceId: string) {
  return prisma.spaceMember.findMany({ where: { spaceId, status: 'active' }, orderBy: { joinedAt: 'asc' } });
}

async function createFriendshipAndSpace(tx: Prisma.TransactionClient, a: string, b: string) {
  if (a === b) throw badRequest('You cannot connect with yourself.');
  const low = a < b ? a : b;
  const high = a < b ? b : a;
  const key = `${low}:${high}`;
  await tx.friendship.upsert({
    where: { userLowId_userHighId: { userLowId: low, userHighId: high } },
    create: { userLowId: low, userHighId: high, status: 'active' },
    update: { status: 'active', endedAt: null, version: { increment: 1 } },
  });
  let space = await tx.space.findUnique({ where: { pairKey: key } });
  if (!space) {
    space = await tx.space.create({ data: { ownerId: low, pairKey: key, title: 'Together', preferences: { taskEditPolicy: 'assignee_or_creator', shareActivity: true } } });
  } else {
    space = await tx.space.update({ where: { id: space.id }, data: { archivedAt: null, version: { increment: 1 } } });
  }
  for (const userId of [low, high]) {
    await tx.spaceMember.upsert({
      where: { spaceId_userId: { spaceId: space.id, userId } },
      create: { spaceId: space.id, userId, role: userId === space.ownerId ? 'owner' : 'member', status: 'active' },
      update: { status: 'active', leftAt: null, role: userId === space.ownerId ? 'owner' : 'member', version: { increment: 1 } },
    });
  }
  return space;
}

// ───────────────────────────── Referrals ─────────────────────────────

togetherRouter.get(
  '/referrals',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const code = await getMyCode(userId);
    const rows = await prisma.referral.findMany({ where: { inviterId: userId }, orderBy: { createdAt: 'desc' } });
    const names = await getUserNames(rows.map((r) => r.inviteeId));
    return dataResponse(res, {
      code,
      shareUrl: `https://lifepilot.app/invite/${code}`,
      referrals: rows.map((r) => ({ ...r, invitee: names.get(r.inviteeId) ?? { displayName: 'LifePilot user', avatarKey: null } })),
      note: 'Codes are permanent while your account is active. When a friend redeems your code once, you become friends and get a private Together space.',
    });
  }),
);

togetherRouter.post(
  '/referrals/redeem',
  asyncHandler(async (req, res) => {
    const body = validate(referralRedeemSchema, req.body);
    const userId = req.user!.userId;
    const codeRow = await prisma.referralCode.findUnique({ where: { code: body.code.trim().toUpperCase() } });
    if (!codeRow || codeRow.revokedAt) throw notFound('Referral code');
    if (codeRow.userId === userId) throw badRequest('You cannot redeem your own referral code.');
    const inviter = await prisma.profile.findUnique({ where: { userId: codeRow.userId } });
    if (!inviter || inviter.accountStatus !== 'active') throw notFound('Referral code');
    if (await areBlocked(userId, codeRow.userId)) throw notFound('Referral code');
    const existing = await prisma.referral.findUnique({ where: { inviteeId: userId } });
    if (existing) throw conflict(errorCodes.CONFLICT, 'You have already redeemed a referral code.');
    const low = userId < codeRow.userId ? userId : codeRow.userId;
    const high = userId < codeRow.userId ? codeRow.userId : userId;
    const friendship = await prisma.friendship.findUnique({ where: { userLowId_userHighId: { userLowId: low, userHighId: high } } });
    if (friendship?.status === 'active') throw conflict(errorCodes.CONFLICT, 'You are already connected with this friend.');
    const result = await prisma.$transaction(async (tx) => {
      const referral = await tx.referral.create({
        data: { inviterId: codeRow.userId, inviteeId: userId, code: codeRow.code, status: 'accepted', acceptedAt: new Date() },
      });
      const space = await createFriendshipAndSpace(tx, userId, codeRow.userId);
      await tx.notification.create({
        data: { userId: codeRow.userId, type: 'together', title: 'Referral redeemed', body: 'Your friend joined with your code. Your private Together space is ready.', targetType: 'space', targetId: space.id, data: { spaceId: space.id } },
      });
      await logActivity(tx, space.id, userId, 'space_joined', 'space', space.id, { via: 'referral' });
      return { referral, space };
    });
    await evaluateAchievements(userId, 'friend_accepted');
    await evaluateAchievements(codeRow.userId, 'friend_accepted');
    return dataResponse(res, result, 201);
  }),
);

// ───────────────────────────── Friends, requests & blocks ─────────────────────────────

togetherRouter.get(
  '/friends/lookup',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const code = (firstParam(req.query.code) ?? '').trim().toUpperCase();
    if (!code) throw badRequest('Enter a friend code.');
    const codeRow = await prisma.referralCode.findUnique({ where: { code } });
    if (!codeRow || codeRow.revokedAt) throw notFound('Friend code');
    if (codeRow.userId === userId) throw badRequest('That is your own code. Share it with a friend.');
    if (await areBlocked(userId, codeRow.userId)) throw notFound('Friend code');
    const profile = await prisma.profile.findUnique({ where: { userId: codeRow.userId } });
    if (!profile || profile.accountStatus !== 'active') throw notFound('Friend code');
    const low = userId < codeRow.userId ? userId : codeRow.userId;
    const high = userId < codeRow.userId ? codeRow.userId : userId;
    const [friendship, pending] = await Promise.all([
      prisma.friendship.findUnique({ where: { userLowId_userHighId: { userLowId: low, userHighId: high } } }),
      prisma.friendRequest.findFirst({
        where: {
          status: 'pending',
          OR: [{ senderId: userId, recipientId: codeRow.userId }, { senderId: codeRow.userId, recipientId: userId }],
        },
      }),
    ]);
    return dataResponse(res, {
      userId: codeRow.userId,
      displayName: profile.displayName,
      avatarKey: profile.avatarKey,
      alreadyFriends: friendship?.status === 'active',
      requestPending: Boolean(pending),
    });
  }),
);

togetherRouter.get(
  '/friend-requests',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const direction = firstParam(req.query.direction) ?? 'all';
    await prisma.friendRequest.updateMany({
      where: { status: 'pending', expiresAt: { lt: new Date() }, OR: [{ senderId: userId }, { recipientId: userId }] },
      data: { status: 'expired', version: { increment: 1 } },
    });
    if (direction === 'history') {
      const past = await prisma.friendRequest.findMany({ where: { OR: [{ senderId: userId }, { recipientId: userId }] }, orderBy: { createdAt: 'desc' }, take: 30 });
      return dataResponse(res, past);
    }
    const rows = await prisma.friendRequest.findMany({
      where: {
        status: 'pending',
        ...(direction === 'incoming' ? { recipientId: userId } : direction === 'outgoing' ? { senderId: userId } : { OR: [{ senderId: userId }, { recipientId: userId }] }),
      },
      orderBy: { createdAt: 'desc' },
    });
    const names = await getUserNames(rows.flatMap((r) => [r.senderId, r.recipientId]));
    return dataResponse(
      res,
      rows.map((r) => ({
        ...r,
        direction: r.recipientId === userId ? 'incoming' : 'outgoing',
        sender: names.get(r.senderId),
        recipient: names.get(r.recipientId),
      })),
    );
  }),
);

togetherRouter.post(
  '/friend-requests',
  asyncHandler(async (req, res) => {
    const body = validate(friendRequestCreateSchema, req.body);
    const userId = req.user!.userId;
    const codeRow = await prisma.referralCode.findUnique({ where: { code: body.code.trim().toUpperCase() } });
    if (!codeRow || codeRow.revokedAt || codeRow.userId === userId) throw notFound('Friend code');
    if (await areBlocked(userId, codeRow.userId)) throw notFound('Friend code');
    const target = await prisma.profile.findUnique({ where: { userId: codeRow.userId } });
    if (!target || target.accountStatus !== 'active') throw notFound('Friend code');
    const low = userId < target.userId ? userId : target.userId;
    const high = userId < target.userId ? target.userId : userId;
    const friendship = await prisma.friendship.findUnique({ where: { userLowId_userHighId: { userLowId: low, userHighId: high } } });
    if (friendship?.status === 'active') throw conflict(errorCodes.CONFLICT, 'You are already friends.');
    const pending = await prisma.friendRequest.findFirst({
      where: {
        status: 'pending',
        OR: [{ senderId: userId, recipientId: target.userId }, { senderId: target.userId, recipientId: userId }],
      },
    });
    if (pending) throw conflict(errorCodes.CONFLICT, pending.senderId === userId ? 'A friend request is already pending.' : 'This person already sent you a friend request. Accept it in your requests list.');
    const request = await prisma.$transaction(async (tx) => {
      const created = await tx.friendRequest.create({
        data: { senderId: userId, recipientId: target.userId, status: 'pending', expiresAt: new Date(Date.now() + 30 * 86400000) },
      });
      await tx.notification.create({
        data: { userId: target.userId, type: 'friend_request', title: 'New friend request', body: 'Someone wants to connect on LifePilot.', targetType: 'friend_request', targetId: created.id, data: { requestId: created.id } },
      });
      return created;
    });
    return dataResponse(res, request, 201);
  }),
);

togetherRouter.patch(
  '/friend-requests/:id',
  asyncHandler(async (req, res) => {
    const body = validate(friendRequestUpdateSchema, req.body);
    const userId = req.user!.userId;
    const request = await prisma.friendRequest.findUnique({ where: { id: String(req.params.id) } });
    if (!request || (request.senderId !== userId && request.recipientId !== userId)) throw notFound('Friend request');
    if (request.status !== 'pending') throw conflict(errorCodes.CONFLICT, `This request is already ${request.status}.`);
    if (request.expiresAt && request.expiresAt < new Date()) {
      await prisma.friendRequest.update({ where: { id: request.id }, data: { status: 'expired', version: { increment: 1 } } });
      throw conflict(errorCodes.CONFLICT, 'This friend request has expired.');
    }
    if (body.action === 'cancel') {
      if (request.senderId !== userId) throw forbidden('Only the sender can cancel this request.');
      const updated = await prisma.friendRequest.update({ where: { id: request.id }, data: { status: 'cancelled', respondedAt: new Date(), version: { increment: 1 } } });
      return dataResponse(res, updated);
    }
    if (request.recipientId !== userId) throw forbidden('Only the recipient can respond to this request.');
    if (body.action === 'reject') {
      const updated = await prisma.friendRequest.update({ where: { id: request.id }, data: { status: 'rejected', respondedAt: new Date(), version: { increment: 1 } } });
      return dataResponse(res, updated);
    }
    if (await areBlocked(request.senderId, request.recipientId)) throw notFound('Friend request');
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.friendRequest.update({ where: { id: request.id }, data: { status: 'accepted', respondedAt: new Date(), version: { increment: 1 } } });
      const space = await createFriendshipAndSpace(tx, request.senderId, request.recipientId);
      await tx.notification.create({
        data: { userId: request.senderId, type: 'friend_request', title: 'Friend request accepted', body: 'You are now connected on LifePilot. Open Together to start sharing.', targetType: 'space', targetId: space.id, data: { spaceId: space.id } },
      });
      await logActivity(tx, space.id, userId, 'space_joined', 'space', space.id, { via: 'friend_request' });
      return { request: updated, space };
    });
    await evaluateAchievements(request.senderId, 'friend_accepted');
    await evaluateAchievements(userId, 'friend_accepted');
    return dataResponse(res, result);
  }),
);

togetherRouter.get(
  '/friends',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const rows = await prisma.friendship.findMany({
      where: { status: 'active', OR: [{ userLowId: userId }, { userHighId: userId }] },
      orderBy: { createdAt: 'asc' },
    });
    const otherIds = rows.map((r) => (r.userLowId === userId ? r.userHighId : r.userLowId));
    const [names, spaces] = await Promise.all([
      getUserNames(otherIds),
      prisma.space.findMany({ where: { pairKey: { in: rows.map((r) => (r.userLowId === userId ? `${r.userLowId}:${r.userHighId}` : `${r.userLowId}:${r.userHighId}`)) }, archivedAt: null } }),
    ]);
    const spaceByPair = new Map(spaces.map((s) => [s.pairKey, s.id]));
    return dataResponse(
      res,
      rows.map((r) => {
        const otherId = r.userLowId === userId ? r.userHighId : r.userLowId;
        return {
          friendshipId: r.id,
          userId: otherId,
          displayName: names.get(otherId)?.displayName ?? 'LifePilot user',
          avatarKey: names.get(otherId)?.avatarKey ?? null,
          friendsSince: r.createdAt,
          spaceId: spaceByPair.get(`${r.userLowId}:${r.userHighId}`) ?? null,
        };
      }),
    );
  }),
);

togetherRouter.get(
  '/blocks',
  asyncHandler(async (req, res) => {
    const rows = await prisma.block.findMany({ where: { blockerId: req.user!.userId }, orderBy: { createdAt: 'desc' } });
    const names = await getUserNames(rows.map((r) => r.blockedId));
    return dataResponse(res, rows.map((r) => ({ ...r, displayName: names.get(r.blockedId)?.displayName ?? 'LifePilot user' })));
  }),
);

togetherRouter.post(
  '/blocks',
  asyncHandler(async (req, res) => {
    const body = validate(blockCreateSchema, req.body);
    const userId = req.user!.userId;
    if (body.userId === userId) throw badRequest('You cannot block yourself.');
    const target = await prisma.profile.findUnique({ where: { userId: body.userId } });
    if (!target) throw notFound('User');
    const low = userId < body.userId ? userId : body.userId;
    const high = userId < body.userId ? body.userId : userId;
    const block = await prisma.$transaction(async (tx) => {
      const created = await tx.block.upsert({
        where: { blockerId_blockedId: { blockerId: userId, blockedId: body.userId } },
        create: { blockerId: userId, blockedId: body.userId },
        update: {},
      });
      await tx.friendship.updateMany({
        where: { userLowId: low, userHighId: high, status: 'active' },
        data: { status: 'ended', endedAt: new Date(), version: { increment: 1 } },
      });
      const space = await tx.space.findUnique({ where: { pairKey: `${low}:${high}` } });
      if (space && !space.archivedAt) {
        await tx.space.update({ where: { id: space.id }, data: { archivedAt: new Date(), version: { increment: 1 } } });
        await tx.spaceMember.updateMany({ where: { spaceId: space.id, status: 'active' }, data: { status: 'left', leftAt: new Date(), version: { increment: 1 } } });
        await tx.sharedReminder.updateMany({ where: { spaceId: space.id, cancelledAt: null }, data: { cancelledAt: new Date(), version: { increment: 1 } } });
      }
      await tx.friendRequest.updateMany({
        where: { status: 'pending', OR: [{ senderId: userId, recipientId: body.userId }, { senderId: body.userId, recipientId: userId }] },
        data: { status: 'cancelled', respondedAt: new Date(), version: { increment: 1 } },
      });
      return created;
    });
    return dataResponse(res, block, 201);
  }),
);

togetherRouter.delete(
  '/blocks/:userId',
  asyncHandler(async (req, res) => {
    await prisma.block.deleteMany({ where: { blockerId: req.user!.userId, blockedId: String(req.params.userId) } });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Spaces ─────────────────────────────

async function spaceSummary(space: { id: string; title: string; ownerId: string; preferences: unknown; createdAt: Date }, userId: string) {
  const [members, goals, tasks, habits, reminders] = await Promise.all([
    activeSpaceMembers(space.id),
    prisma.sharedGoal.count({ where: { spaceId: space.id, archivedAt: null } }),
    prisma.sharedTask.count({ where: { spaceId: space.id, deletedAt: null, status: { not: 'archived' } } }),
    prisma.sharedHabit.count({ where: { spaceId: space.id, archivedAt: null } }),
    prisma.sharedReminder.count({ where: { spaceId: space.id, cancelledAt: null, scheduledAt: { gte: new Date() } } }),
  ]);
  const names = await getUserNames(members.map((m) => m.userId));
  const mine = members.find((m) => m.userId === userId);
  return {
    id: space.id,
    title: space.title,
    ownerId: space.ownerId,
    role: mine?.role ?? 'member',
    muted: mine?.muted ?? false,
    preferences: space.preferences,
    createdAt: space.createdAt,
    members: members.map((m) => ({ userId: m.userId, role: m.role, muted: m.muted, displayName: names.get(m.userId)?.displayName ?? 'LifePilot user', avatarKey: names.get(m.userId)?.avatarKey ?? null })),
    counts: { goals, tasks, habits, upcomingReminders: reminders },
  };
}

togetherRouter.get(
  '/spaces',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const memberships = await prisma.spaceMember.findMany({ where: { userId, status: 'active' }, include: { space: true } });
    const active = memberships.filter((m) => !m.space.archivedAt).map((m) => m.space);
    return dataResponse(res, await Promise.all(active.map((s) => spaceSummary(s, userId))));
  }),
);

togetherRouter.post(
  '/spaces',
  asyncHandler(async (req, res) => {
    const body = validate(spaceCreateSchema, req.body ?? {});
    const userId = req.user!.userId;
    if (!body.friendId) throw badRequest('friendId is required.', { friendId: ['Choose a friend'] });
    if (body.friendId === userId) throw badRequest('You cannot create a space with yourself.');
    const low = userId < body.friendId ? userId : body.friendId;
    const high = userId < body.friendId ? body.friendId : userId;
    const friendship = await prisma.friendship.findUnique({ where: { userLowId_userHighId: { userLowId: low, userHighId: high } } });
    if (!friendship || friendship.status !== 'active') throw forbidden('Only accepted friends can create a shared space.');
    const space = await prisma.$transaction((tx) => createFriendshipAndSpace(tx, userId, body.friendId!));
    return dataResponse(res, await spaceSummary(space, userId), 200);
  }),
);

togetherRouter.get(
  '/spaces/:id',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const member = await requireMember(String(req.params.id), userId);
    return dataResponse(res, await spaceSummary(member.space, userId));
  }),
);

togetherRouter.patch(
  '/spaces/:id',
  asyncHandler(async (req, res) => {
    const body = validate(spaceUpdateSchema, req.body);
    const userId = req.user!.userId;
    const member = await requireMember(String(req.params.id), userId);
    assertVersion(member.space.version, body.expectedVersion);
    if (member.role !== 'owner' && body.title !== undefined) throw forbidden('Only the space owner can rename this space.');
    const updated = await prisma.space.update({
      where: { id: member.spaceId },
      data: { ...(body.title !== undefined ? { title: body.title } : {}), version: { increment: 1 } },
    });
    return dataResponse(res, await spaceSummary(updated, userId));
  }),
);

togetherRouter.patch(
  '/spaces/:id/preferences',
  asyncHandler(async (req, res) => {
    const body = validate(spacePreferencesSchema, req.body);
    const userId = req.user!.userId;
    const member = await requireMember(String(req.params.id), userId);
    const current = (member.space.preferences && typeof member.space.preferences === 'object' ? member.space.preferences : {}) as Record<string, unknown>;
    const [space] = await prisma.$transaction([
      prisma.space.update({
        where: { id: member.spaceId },
        data: {
          preferences: {
            ...current,
            ...(body.taskEditPolicy !== undefined ? { taskEditPolicy: body.taskEditPolicy } : {}),
            ...(body.shareActivity !== undefined ? { shareActivity: body.shareActivity } : {}),
          } as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
      }),
      prisma.spaceMember.update({
        where: { spaceId_userId: { spaceId: member.spaceId, userId } },
        data: { ...(body.muted !== undefined ? { muted: body.muted } : {}), version: { increment: 1 } },
      }),
    ]);
    return dataResponse(res, await spaceSummary(space, userId));
  }),
);

togetherRouter.post(
  '/spaces/:id/leave',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const member = await requireMember(String(req.params.id), userId);
    const members = await activeSpaceMembers(member.spaceId);
    const remaining = members.filter((m) => m.userId !== userId);
    await prisma.$transaction(async (tx) => {
      await tx.spaceMember.update({
        where: { spaceId_userId: { spaceId: member.spaceId, userId } },
        data: { status: 'left', leftAt: new Date(), version: { increment: 1 } },
      });
      if (remaining.length === 0) {
        await tx.space.update({ where: { id: member.spaceId }, data: { archivedAt: new Date(), version: { increment: 1 } } });
      } else if (member.role === 'owner') {
        await tx.space.update({ where: { id: member.spaceId }, data: { ownerId: remaining[0]!.userId, version: { increment: 1 } } });
        await tx.spaceMember.update({ where: { spaceId_userId: { spaceId: member.spaceId, userId: remaining[0]!.userId } }, data: { role: 'owner', version: { increment: 1 } } });
      }
      const otherIds = remaining.map((m) => m.userId);
      for (const other of otherIds) {
        const low = userId < other ? userId : other;
        const high = userId < other ? other : userId;
        await tx.friendship.updateMany({ where: { userLowId: low, userHighId: high, status: 'active' }, data: { status: 'ended', endedAt: new Date(), version: { increment: 1 } } });
      }
      await tx.sharedHabitMember.updateMany({ where: { userId }, data: { optedOutAt: new Date() } });
      await tx.sharedTask.updateMany({ where: { spaceId: member.spaceId, assigneeId: userId }, data: { assigneeId: null, assignmentStatus: 'none', version: { increment: 1 } } });
      if (remaining.length > 0) {
        await tx.notification.createMany({
          data: remaining.map((m) => ({ userId: m.userId, type: 'together', title: 'A friend left the space', body: 'Shared access was updated. You can still view the content that remains.', targetType: 'together', targetId: null, data: {} })),
        });
      }
    });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Shared goals ─────────────────────────────

async function goalForMember(userId: string, goalId: string) {
  const goal = await prisma.sharedGoal.findUnique({ where: { id: goalId } });
  if (!goal) throw notFound('Shared goal');
  await requireMember(goal.spaceId, userId);
  return goal;
}

async function goalWithProgress(goal: { id: string; spaceId: string; createdBy: string; title: string; target: Prisma.Decimal; unit: string; dueAt: Date | null; status: string; agreedAt: Date | null; agreedBy: string | null; version: number; archivedAt: Date | null; createdAt: Date; updatedAt: Date }) {
  const contributions = await prisma.goalContribution.findMany({ where: { goalId: goal.id }, orderBy: { createdAt: 'desc' } });
  const names = await getUserNames([goal.createdBy, ...contributions.map((c) => c.userId)]);
  const current = contributions.reduce((sum, c) => sum + Number(c.amount), 0);
  const target = Number(goal.target);
  const byMember = new Map<string, number>();
  for (const c of contributions) byMember.set(c.userId, (byMember.get(c.userId) ?? 0) + Number(c.amount));
  return {
    ...goal,
    target,
    current: Math.round(current * 100) / 100,
    remaining: Math.max(0, Math.round((target - current) * 100) / 100),
    progressPercent: target > 0 ? Math.max(0, Math.min(100, Math.round((current / target) * 100))) : 0,
    createdByName: names.get(goal.createdBy)?.displayName ?? 'LifePilot user',
    contributions: contributions.map((c) => ({ ...c, amount: Number(c.amount), userName: names.get(c.userId)?.displayName ?? 'LifePilot user' })),
    memberTotals: Array.from(byMember.entries()).map(([uid, total]) => ({ userId: uid, displayName: names.get(uid)?.displayName ?? 'LifePilot user', total: Math.round(total * 100) / 100 })),
  };
}

togetherRouter.get(
  '/spaces/:id/goals',
  asyncHandler(async (req, res) => {
    const member = await requireMember(String(req.params.id), req.user!.userId);
    const includeArchived = req.query.includeArchived === 'true';
    const rows = await prisma.sharedGoal.findMany({
      where: { spaceId: member.spaceId, ...(includeArchived ? {} : { archivedAt: null }) },
      orderBy: { createdAt: 'desc' },
    });
    return dataResponse(res, await Promise.all(rows.map(goalWithProgress)));
  }),
);

togetherRouter.post(
  '/spaces/:id/goals',
  asyncHandler(async (req, res) => {
    const body = validate(sharedGoalCreateSchema, req.body);
    const userId = req.user!.userId;
    const member = await requireMember(String(req.params.id), userId);
    const created = await prisma.$transaction(async (tx) => {
      const goal = await tx.sharedGoal.create({
        data: { spaceId: member.spaceId, createdBy: userId, title: body.title, target: body.target.toFixed(2), unit: body.unit, dueAt: body.dueAt ? new Date(body.dueAt) : null, status: 'pending_agreement' },
      });
      await logActivity(tx, member.spaceId, userId, 'shared_goal_created', 'shared_goal', goal.id, { title: goal.title });
      await notifyMembers(tx, member.spaceId, userId, { type: 'together', title: 'New shared goal to agree', body: `${body.title} is waiting for your agreement.`, targetType: 'shared_goal', targetId: goal.id });
      return goal;
    });
    return dataResponse(res, await goalWithProgress(created), 201);
  }),
);

togetherRouter.patch(
  '/shared-goals/:id',
  asyncHandler(async (req, res) => {
    const body = validate(sharedGoalUpdateSchema, req.body);
    const userId = req.user!.userId;
    const goal = await goalForMember(userId, String(req.params.id));
    assertVersion(goal.version, body.expectedVersion);
    if (goal.status === 'archived') throw conflict(errorCodes.CONFLICT, 'This shared goal is archived.');
    const otherId = (await activeSpaceMembers(goal.spaceId)).find((m) => m.userId !== userId)?.userId;
    const updated = await prisma.$transaction(async (tx) => {
      const data: Prisma.SharedGoalUpdateInput = { version: { increment: 1 } };
      const edits = body.title !== undefined || body.target !== undefined || body.unit !== undefined || body.dueAt !== undefined;
      if (edits) {
        if (goal.status !== 'pending_agreement' && goal.status !== 'active') throw conflict(errorCodes.CONFLICT, `Cannot edit a ${goal.status} shared goal.`);
        if (goal.status === 'pending_agreement' && goal.createdBy !== userId) throw forbidden('Only the goal creator can edit it before both friends agree.');
        if (body.title !== undefined) data.title = body.title;
        if (body.target !== undefined) data.target = body.target.toFixed(2);
        if (body.unit !== undefined) data.unit = body.unit;
        if (body.dueAt !== undefined) data.dueAt = body.dueAt ? new Date(body.dueAt) : null;
      }
      let next = goal;
      if (body.action) {
        if (body.action === 'agree') {
          if (goal.status !== 'pending_agreement' || goal.createdBy === userId) throw conflict(errorCodes.CONFLICT, 'This goal is not waiting for your agreement.');
          next = await tx.sharedGoal.update({ where: { id: goal.id }, data: { ...data, status: 'active', agreedAt: new Date(), agreedBy: userId } });
          await logActivity(tx, goal.spaceId, userId, 'shared_goal_agreed', 'shared_goal', goal.id, { title: goal.title });
          await notifyMembers(tx, goal.spaceId, userId, { type: 'together', title: 'Shared goal agreed', body: `${goal.title} is now active.`, targetType: 'shared_goal', targetId: goal.id });
        } else if (body.action === 'reject') {
          if (goal.status !== 'pending_agreement' || goal.createdBy === userId) throw conflict(errorCodes.CONFLICT, 'This goal is not waiting for your response.');
          next = await tx.sharedGoal.update({ where: { id: goal.id }, data: { ...data, status: 'rejected' } });
          await logActivity(tx, goal.spaceId, userId, 'shared_goal_rejected', 'shared_goal', goal.id, { title: goal.title });
          await notifyMembers(tx, goal.spaceId, userId, { type: 'together', title: 'Shared goal declined', body: `${goal.title} was declined.`, targetType: 'shared_goal', targetId: goal.id });
        } else if (body.action === 'complete') {
          if (goal.status !== 'active') throw conflict(errorCodes.CONFLICT, 'Only active goals can be completed.');
          next = await tx.sharedGoal.update({ where: { id: goal.id }, data: { ...data, status: 'completed' } });
          await logActivity(tx, goal.spaceId, userId, 'shared_goal_completed', 'shared_goal', goal.id, { title: goal.title });
          await notifyMembers(tx, goal.spaceId, userId, { type: 'together', title: 'Shared goal completed', body: `You completed “${goal.title}” together!`, targetType: 'shared_goal', targetId: goal.id });
        } else if (body.action === 'reopen') {
          if (!['completed', 'rejected'].includes(goal.status)) throw conflict(errorCodes.CONFLICT, 'Only completed or rejected goals can be reopened.');
          if (goal.createdBy !== userId && goal.status === 'rejected') throw forbidden('Only the goal creator can reopen a rejected goal.');
          next = await tx.sharedGoal.update({ where: { id: goal.id }, data: { ...data, status: 'active' } });
          await logActivity(tx, goal.spaceId, userId, 'shared_goal_reopened', 'shared_goal', goal.id, { title: goal.title });
        } else if (body.action === 'archive') {
          next = await tx.sharedGoal.update({ where: { id: goal.id }, data: { ...data, status: 'archived', archivedAt: new Date() } });
          await logActivity(tx, goal.spaceId, userId, 'shared_goal_archived', 'shared_goal', goal.id, { title: goal.title });
        }
      } else {
        if (!edits) return goal;
        next = await tx.sharedGoal.update({ where: { id: goal.id }, data });
      }
      void otherId;
      return next;
    });
    return dataResponse(res, await goalWithProgress(updated));
  }),
);

togetherRouter.get(
  '/shared-goals/:id',
  asyncHandler(async (req, res) => {
    const goal = await goalForMember(req.user!.userId, String(req.params.id));
    return dataResponse(res, await goalWithProgress(goal));
  }),
);

togetherRouter.delete(
  '/shared-goals/:id',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const goal = await goalForMember(userId, String(req.params.id));
    if (goal.createdBy !== userId) throw forbidden('Only the goal creator can remove it.');
    const updated = await prisma.sharedGoal.update({ where: { id: goal.id }, data: { status: 'archived', archivedAt: new Date(), version: { increment: 1 } } });
    await logActivity(prisma, goal.spaceId, userId, 'shared_goal_archived', 'shared_goal', goal.id, { title: goal.title });
    return dataResponse(res, await goalWithProgress(updated));
  }),
);

togetherRouter.post(
  '/shared-goals/:id/contributions',
  asyncHandler(async (req, res) => {
    const body = validate(sharedGoalContributionSchema, req.body);
    const userId = req.user!.userId;
    const goal = await goalForMember(userId, String(req.params.id));
    if (goal.status !== 'active') throw conflict(errorCodes.CONFLICT, 'Contributions can only be logged for active shared goals.');
    const headerKey = req.headers['idempotency-key'];
    const idempotencyKey = typeof headerKey === 'string' && headerKey.length >= 8 ? headerKey : randomUUID();
    const existing = await prisma.goalContribution.findUnique({ where: { goalId_userId_idempotencyKey: { goalId: goal.id, userId, idempotencyKey } } });
    if (existing) return dataResponse(res, existing, 200);
    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
    const today = todayInTimezone(profile.timezone);
    const contributions = await prisma.goalContribution.findMany({ where: { goalId: goal.id } });
    const total = contributions.reduce((sum, c) => sum + Number(c.amount), 0);
    const mine = contributions.filter((c) => c.userId === userId).reduce((sum, c) => sum + Number(c.amount), 0);
    if (total + body.amount < 0) throw badRequest('This contribution would make the goal total negative.', { amount: ['Total cannot be negative'] });
    if (mine + body.amount < 0) throw badRequest('This would make your own contributions negative.', { amount: ['Your total cannot be negative'] });
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.goalContribution.create({
        data: { goalId: goal.id, userId, amount: body.amount.toFixed(2), note: body.note ?? null, idempotencyKey, occurredOn: dateOnly(today) },
      });
      await logActivity(tx, goal.spaceId, userId, 'shared_goal_contribution', 'shared_goal', goal.id, { amount: body.amount, title: goal.title });
      return row;
    });
    return dataResponse(res, created, 201);
  }),
);

togetherRouter.delete(
  '/shared-goals/:goalId/contributions/:contributionId',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const goal = await goalForMember(userId, String(req.params.goalId));
    const contribution = await prisma.goalContribution.findFirst({ where: { id: String(req.params.contributionId), goalId: goal.id } });
    if (!contribution) throw notFound('Contribution');
    if (contribution.userId !== userId) throw forbidden('You can only remove your own contributions.');
    const all = await prisma.goalContribution.findMany({ where: { goalId: goal.id } });
    const total = all.reduce((sum, c) => sum + Number(c.amount), 0);
    if (total - Number(contribution.amount) < 0) {
      await prisma.goalContribution.update({ where: { id: contribution.id }, data: { amount: (-Number(contribution.amount)).toFixed(2) } });
    } else {
      await prisma.goalContribution.delete({ where: { id: contribution.id } });
    }
    await logActivity(prisma, goal.spaceId, userId, 'shared_goal_contribution_removed', 'shared_goal', goal.id, { title: goal.title });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Shared tasks ─────────────────────────────

async function taskForMember(userId: string, taskId: string) {
  const task = await prisma.sharedTask.findFirst({ where: { id: taskId, deletedAt: null } });
  if (!task) throw notFound('Shared task');
  const member = await requireMember(task.spaceId, userId);
  return { task, member };
}

async function taskRows(tasks: Array<Prisma.SharedTaskGetPayload<object>>) {
  const names = await getUserNames(tasks.flatMap((t) => [t.createdBy, ...(t.assigneeId ? [t.assigneeId] : []), ...(t.completedBy ? [t.completedBy] : [])]));
  return tasks.map((t) => ({
    ...t,
    createdByName: names.get(t.createdBy)?.displayName ?? 'LifePilot user',
    assigneeName: t.assigneeId ? names.get(t.assigneeId)?.displayName ?? 'LifePilot user' : null,
    completedByName: t.completedBy ? names.get(t.completedBy)?.displayName ?? 'LifePilot user' : null,
  }));
}

togetherRouter.get(
  '/spaces/:id/tasks',
  asyncHandler(async (req, res) => {
    const member = await requireMember(String(req.params.id), req.user!.userId);
    const status = firstParam(req.query.status);
    const rows = await prisma.sharedTask.findMany({
      where: { spaceId: member.spaceId, deletedAt: null, ...(status ? { status } : {}) },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { createdAt: 'desc' }],
    });
    return dataResponse(res, await taskRows(rows));
  }),
);

togetherRouter.post(
  '/spaces/:id/tasks',
  asyncHandler(async (req, res) => {
    const body = validate(sharedTaskCreateSchema, req.body);
    const userId = req.user!.userId;
    const member = await requireMember(String(req.params.id), userId);
    if (body.assigneeId) {
      const assignee = await requireMember(member.spaceId, body.assigneeId);
      if (assignee.userId !== body.assigneeId) throw notFound('Space member');
    }
    const pending = body.assigneeId && body.assigneeId !== userId;
    const created = await prisma.$transaction(async (tx) => {
      const task = await tx.sharedTask.create({
        data: {
          spaceId: member.spaceId,
          createdBy: userId,
          title: body.title,
          assigneeId: body.assigneeId ?? null,
          assignmentStatus: pending ? 'pending' : 'none',
          dueAt: body.dueAt ? new Date(body.dueAt) : null,
          status: 'open',
        },
      });
      await logActivity(tx, member.spaceId, userId, 'shared_task_created', 'shared_task', task.id, { title: task.title });
      await notifyMembers(tx, member.spaceId, userId, {
        type: 'together',
        title: pending ? 'A shared task was assigned to you' : 'New shared task',
        body: pending ? `${body.title} is waiting for you to accept or decline.` : body.title,
        targetType: 'shared_task',
        targetId: task.id,
      });
      return task;
    });
    return dataResponse(res, (await taskRows([created]))[0], 201);
  }),
);

togetherRouter.patch(
  '/shared-tasks/:id',
  asyncHandler(async (req, res) => {
    const body = validate(sharedTaskUpdateSchema, req.body);
    const userId = req.user!.userId;
    const { task, member } = await taskForMember(userId, String(req.params.id));
    assertVersion(task.version, body.expectedVersion);
    const spacePrefs = (member.space.preferences ?? {}) as { taskEditPolicy?: string };
    const policyBoth = spacePrefs.taskEditPolicy === 'both';
    const isCreator = task.createdBy === userId;
    const isAssignee = task.assigneeId === userId;
    const allowed = isCreator || policyBoth || isAssignee;
    if (!allowed) throw forbidden('Only the task creator or assignee can update this task.');
    const assignsSomeoneElse = body.assigneeId !== undefined && body.assigneeId !== null && body.assigneeId !== userId;
    if (assignsSomeoneElse && !isCreator && !policyBoth) throw forbidden('Only the task creator can reassign this task.');
    if (body.assigneeId !== undefined && body.assigneeId !== null) await requireMember(task.spaceId, body.assigneeId);

    let nextAssigneeId: string | null | undefined = body.assigneeId;
    let nextAssignment: string | undefined;
    const status = body.status ?? task.status;
    const assignmentStatus = task.assignmentStatus;
    if (body.action === 'accept_assignment') {
      if (!isAssignee || assignmentStatus !== 'pending') throw conflict(errorCodes.CONFLICT, 'There is no pending assignment for you on this task.');
      nextAssignment = 'accepted';
    } else if (body.action === 'decline_assignment') {
      if (!isAssignee || assignmentStatus !== 'pending') throw conflict(errorCodes.CONFLICT, 'There is no pending assignment for you on this task.');
      nextAssigneeId = null;
      nextAssignment = 'declined';
    } else if (body.action === 'reopen') {
      if (status !== 'open') throw conflict(errorCodes.CONFLICT, 'This task is already open.');
    }
    if (body.assigneeId !== undefined && body.assigneeId !== task.assigneeId) {
      nextAssignment = body.assigneeId && body.assigneeId !== userId ? 'pending' : 'none';
    }
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.sharedTask.update({
        where: { id: task.id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(nextAssigneeId !== undefined ? { assigneeId: nextAssigneeId } : {}),
          ...(body.dueAt !== undefined ? { dueAt: body.dueAt ? new Date(body.dueAt) : null } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(nextAssignment !== undefined ? { assignmentStatus: nextAssignment, assignmentRespondedAt: body.action ? new Date() : null } : {}),
          ...(status === 'completed' && task.status !== 'completed' ? { completedAt: new Date(), completedBy: userId } : {}),
          ...(body.action === 'reopen' || (body.status === 'open' && task.status !== 'open') ? { completedAt: null, completedBy: null } : {}),
          version: { increment: 1 },
        },
      });
      if (nextAssignment === 'pending' && nextAssigneeId) {
        await notifyMembers(tx, task.spaceId, userId, { type: 'together', title: 'A shared task was assigned', body: `${row.title} is waiting for a response.`, targetType: 'shared_task', targetId: row.id });
      }
      if (status !== task.status) {
        const event = status === 'completed' ? 'shared_task_completed' : body.action === 'reopen' || status === 'open' ? 'shared_task_reopened' : 'shared_task_updated';
        await logActivity(tx, task.spaceId, userId, event, 'shared_task', row.id, { title: row.title });
        if (status === 'completed') {
          await notifyMembers(tx, task.spaceId, userId, { type: 'together', title: 'Shared task completed', body: `“${row.title}” is done.`, targetType: 'shared_task', targetId: row.id });
        }
      } else if (body.action && body.action !== 'accept_assignment' && body.action !== 'decline_assignment') {
        await logActivity(tx, task.spaceId, userId, 'shared_task_updated', 'shared_task', row.id, { title: row.title });
      }
      return row;
    });
    return dataResponse(res, (await taskRows([updated]))[0]);
  }),
);

togetherRouter.delete(
  '/shared-tasks/:id',
  asyncHandler(async (req, res) => {
    const { task } = await taskForMember(req.user!.userId, String(req.params.id));
    if (task.createdBy !== req.user!.userId) throw forbidden('Only the task creator can delete it.');
    await prisma.sharedTask.update({ where: { id: task.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    await logActivity(prisma, task.spaceId, req.user!.userId, 'shared_task_deleted', 'shared_task', task.id, { title: task.title });
    return res.status(204).send();
  }),
);

// ───────────────────────────── Shared habits ─────────────────────────────

async function habitForMember(userId: string, habitId: string) {
  const habit = await prisma.sharedHabit.findUnique({ where: { id: habitId } });
  if (!habit) throw notFound('Shared habit');
  const member = await requireMember(habit.spaceId, userId);
  return { habit, member };
}

async function habitRows(habits: Array<Prisma.SharedHabitGetPayload<object>>, date?: string) {
  const rows = [];
  for (const habit of habits) {
    const members = await prisma.sharedHabitMember.findMany({ where: { habitId: habit.id } });
    const names = await getUserNames(members.map((m) => m.userId));
    const spaceMembers = await activeSpaceMembers(habit.spaceId);
    const today = date ?? todayInTimezone(habit.timezone);
    const logs = await prisma.sharedHabitLog.findMany({ where: { habitId: habit.id, localDate: dateOnly(today) } });
    const memberData = spaceMembers.map((m) => {
      const hm = members.find((x) => x.userId === m.userId);
      const optedIn = Boolean(hm?.optedInAt && !hm?.optedOutAt);
      const log = logs.find((l) => l.userId === m.userId);
      return {
        userId: m.userId,
        displayName: names.get(m.userId)?.displayName ?? 'LifePilot user',
        optedIn,
        completedToday: optedIn ? Boolean(log?.completed) : false,
        streak: 0,
      };
    });
    rows.push({ ...habit, date: today, members: memberData, logs: date ? logs.filter((l) => memberData.find((m) => m.userId === l.userId)?.optedIn) : undefined });
  }
  return rows;
}

togetherRouter.get(
  '/spaces/:id/habits',
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const member = await requireMember(String(req.params.id), userId);
    const date = firstParam(req.query.date);
    if (date && !DATE_RE.test(date)) throw badRequest('date must use YYYY-MM-DD.');
    const habits = await prisma.sharedHabit.findMany({ where: { spaceId: member.spaceId, archivedAt: null }, orderBy: { createdAt: 'desc' } });
    return dataResponse(res, await habitRows(habits, date));
  }),
);

togetherRouter.post(
  '/spaces/:id/habits',
  asyncHandler(async (req, res) => {
    const body = validate(sharedHabitCreateSchema, req.body);
    const userId = req.user!.userId;
    const member = await requireMember(String(req.params.id), userId);
    const members = await activeSpaceMembers(member.spaceId);
    const created = await prisma.$transaction(async (tx) => {
      const habit = await tx.sharedHabit.create({
        data: { spaceId: member.spaceId, createdBy: userId, title: body.title, schedule: body.schedule as object, timezone: body.timezone },
      });
      for (const m of members) {
        await tx.sharedHabitMember.create({ data: { habitId: habit.id, userId: m.userId, optedInAt: m.userId === userId ? new Date() : null } });
      }
      await logActivity(tx, member.spaceId, userId, 'shared_habit_created', 'shared_habit', habit.id, { title: habit.title });
      await notifyMembers(tx, member.spaceId, userId, { type: 'together', title: 'New shared habit', body: `“${habit.title}” was added. Choose whether to opt in.`, targetType: 'shared_habit', targetId: habit.id });
      return habit;
    });
    return dataResponse(res, (await habitRows([created]))[0], 201);
  }),
);

togetherRouter.patch(
  '/shared-habits/:id',
  asyncHandler(async (req, res) => {
    const body = validate(sharedHabitUpdateSchema, req.body);
    const userId = req.user!.userId;
    const { habit } = await habitForMember(userId, String(req.params.id));
    assertVersion(habit.version, body.expectedVersion);
    if (habit.archivedAt) throw conflict(errorCodes.CONFLICT, 'This shared habit is archived.');
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.sharedHabit.update({
        where: { id: habit.id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.schedule !== undefined ? { schedule: body.schedule as object } : {}),
          ...(body.archived !== undefined ? { archivedAt: body.archived ? new Date() : null } : {}),
          version: { increment: 1 },
        },
      });
      if (body.optIn !== undefined) {
        const current = await tx.sharedHabitMember.findUnique({ where: { habitId_userId: { habitId: habit.id, userId } } });
        await tx.sharedHabitMember.upsert({
          where: { habitId_userId: { habitId: habit.id, userId } },
          create: { habitId: habit.id, userId, optedInAt: body.optIn ? new Date() : null, optedOutAt: body.optIn ? null : new Date() },
          update: { optedInAt: body.optIn ? current?.optedInAt ?? new Date() : current?.optedInAt ?? null, optedOutAt: body.optIn ? null : new Date() },
        });
      }
      if (body.archived) {
        await tx.sharedHabitMember.updateMany({ where: { habitId: habit.id }, data: { optedOutAt: new Date() } });
        await logActivity(tx, habit.spaceId, userId, 'shared_habit_archived', 'shared_habit', habit.id, { title: row.title });
      } else if (body.title !== undefined || body.schedule !== undefined) {
        await logActivity(tx, habit.spaceId, userId, 'shared_habit_updated', 'shared_habit', habit.id, { title: row.title });
      }
      return row;
    });
    return dataResponse(res, (await habitRows([updated]))[0]);
  }),
);

togetherRouter.put(
  '/shared-habits/:id/checkins/:date',
  asyncHandler(async (req, res) => {
    const body = validate(sharedHabitCheckinSchema, req.body ?? {});
    const userId = req.user!.userId;
    const { habit } = await habitForMember(userId, String(req.params.id));
    if (habit.archivedAt) throw conflict(errorCodes.CONFLICT, 'This shared habit is archived.');
    const date = String(req.params.date);
    if (!DATE_RE.test(date)) throw badRequest('Date must use YYYY-MM-DD.');
    const today = todayInTimezone(habit.timezone);
    if (date > today) throw badRequest('Future check-ins are not allowed.');
    const habitMember = await prisma.sharedHabitMember.findUnique({ where: { habitId_userId: { habitId: habit.id, userId } } });
    if (!habitMember?.optedInAt || habitMember.optedOutAt) throw badRequest('Opt in to this shared habit before checking in.');
    if (habit.createdAt && date < localDateInTimezone(habit.createdAt, habit.timezone)) throw badRequest('Cannot check in before the habit was created.');
    if (!isScheduledOn(habit.schedule as Recurrence, date, localDateInTimezone(habit.createdAt, habit.timezone))) throw badRequest('This day is not on the shared habit schedule.');
    const log = await prisma.sharedHabitLog.upsert({
      where: { habitId_userId_localDate: { habitId: habit.id, userId, localDate: dateOnly(date) } },
      create: { habitId: habit.id, userId, localDate: dateOnly(date), completed: body.completed },
      update: { completed: body.completed, recordedAt: new Date() },
    });
    if (body.completed) {
      await logActivity(prisma, habit.spaceId, userId, 'shared_habit_completed', 'shared_habit', habit.id, { title: habit.title, date });
      await notifyMembers(prisma, habit.spaceId, userId, { type: 'together', title: 'Shared habit check-in', body: `A friend completed “${habit.title}” for ${date}.`, targetType: 'shared_habit', targetId: habit.id });
    }
    return dataResponse(res, log);
  }),
);

// ───────────────────────────── Shared reminders & calendar ─────────────────────────────

async function reminderForMember(userId: string, reminderId: string) {
  const reminder = await prisma.sharedReminder.findUnique({ where: { id: reminderId } });
  if (!reminder) throw notFound('Shared reminder');
  const member = await requireMember(reminder.spaceId, userId);
  return { reminder, member };
}

async function reminderRow(reminder: Prisma.SharedReminderGetPayload<object>) {
  const recipients = await prisma.reminderRecipient.findMany({ where: { reminderId: reminder.id } });
  const names = await getUserNames([reminder.createdBy, ...recipients.map((r) => r.userId)]);
  return {
    ...reminder,
    createdByName: names.get(reminder.createdBy)?.displayName ?? 'LifePilot user',
    recipients: recipients.map((r) => ({ ...r, displayName: names.get(r.userId)?.displayName ?? 'LifePilot user' })),
  };
}

togetherRouter.get(
  '/spaces/:id/reminders',
  asyncHandler(async (req, res) => {
    const member = await requireMember(String(req.params.id), req.user!.userId);
    const rows = await prisma.sharedReminder.findMany({ where: { spaceId: member.spaceId, cancelledAt: null }, orderBy: { scheduledAt: 'asc' } });
    return dataResponse(res, await Promise.all(rows.map(reminderRow)));
  }),
);

togetherRouter.post(
  '/spaces/:id/reminders',
  asyncHandler(async (req, res) => {
    const body = validate(sharedReminderCreateSchema, req.body);
    const userId = req.user!.userId;
    const member = await requireMember(String(req.params.id), userId);
    if (new Date(body.scheduledAt).getTime() <= Date.now()) {
      throw badRequest('Reminder time must be in the future.', { scheduledAt: ['Must be in the future'] });
    }
    const members = await activeSpaceMembers(member.spaceId);
    const created = await prisma.$transaction(async (tx) => {
      const reminder = await tx.sharedReminder.create({
        data: { spaceId: member.spaceId, createdBy: userId, title: body.title, scheduledAt: new Date(body.scheduledAt), timezone: body.timezone, recurrence: body.recurrence ? (body.recurrence as object) : undefined },
      });
      for (const m of members) {
        await tx.reminderRecipient.create({ data: { reminderId: reminder.id, userId: m.userId, consent: m.userId === userId ? 'accepted' : 'pending', respondedAt: m.userId === userId ? new Date() : null } });
      }
      await logActivity(tx, member.spaceId, userId, 'shared_reminder_created', 'shared_reminder', reminder.id, { title: reminder.title });
      await notifyMembers(tx, member.spaceId, userId, { type: 'shared_reminder_invitation', title: 'Shared reminder invitation', body: `“${reminder.title}” — accept or decline in Together.`, targetType: 'shared_reminder', targetId: reminder.id });
      return reminder;
    });
    return dataResponse(res, await reminderRow(created), 201);
  }),
);

togetherRouter.patch(
  '/shared-reminders/:id',
  asyncHandler(async (req, res) => {
    const body = validate(sharedReminderUpdateSchema, req.body);
    const userId = req.user!.userId;
    const { reminder, member } = await reminderForMember(userId, String(req.params.id));
    assertVersion(reminder.version, body.expectedVersion);
    if (reminder.cancelledAt) throw conflict(errorCodes.CONFLICT, 'This shared reminder was cancelled.');
    if (body.action === 'cancel') {
      if (reminder.createdBy !== userId) throw forbidden('Only the reminder creator can cancel it.');
      const cancelled = await prisma.sharedReminder.update({ where: { id: reminder.id }, data: { cancelledAt: new Date(), version: { increment: 1 } } });
      await logActivity(prisma, reminder.spaceId, userId, 'shared_reminder_cancelled', 'shared_reminder', reminder.id, { title: reminder.title });
      return dataResponse(res, await reminderRow(cancelled));
    }
    if (body.action === 'accept' || body.action === 'decline') {
      if (reminder.createdBy === userId) throw conflict(errorCodes.CONFLICT, 'You created this reminder and already receive it.');
      const recipient = await prisma.reminderRecipient.findUnique({ where: { reminderId_userId: { reminderId: reminder.id, userId } } });
      if (!recipient || recipient.consent !== 'pending') throw conflict(errorCodes.CONFLICT, 'There is no pending invitation for you.');
      await prisma.$transaction(async (tx) => {
        await tx.reminderRecipient.update({ where: { id: recipient.id }, data: { consent: body.action === 'accept' ? 'accepted' : 'declined', respondedAt: new Date() } });
        await logActivity(tx, reminder.spaceId, userId, body.action === 'accept' ? 'shared_reminder_accepted' : 'shared_reminder_declined', 'shared_reminder', reminder.id, { title: reminder.title });
        await notifyMembers(tx, reminder.spaceId, userId, { type: 'shared_reminder', title: body.action === 'accept' ? 'Shared reminder accepted' : 'Shared reminder declined', body: reminder.title, targetType: 'shared_reminder', targetId: reminder.id });
        // If the reminder is already due, enqueue delivery for this recipient so they are notified even
        // when the reminder was created and delivered to earlier recipients before they accepted.
        if (body.action === 'accept' && reminder.scheduledAt <= new Date()) {
          await tx.job.create({
            data: {
              type: 'deliver_shared_reminder',
              runAt: new Date(),
              dedupeKey: `shared_reminder_deliver:${reminder.id}:${userId}`,
              payload: { reminderId: reminder.id, scheduledAt: reminder.scheduledAt.toISOString() },
            },
          });
        }
      });
      return dataResponse(res, await reminderRow(reminder));
    }
    if (reminder.createdBy !== userId) throw forbidden('Only the reminder creator can edit it.');
    const updated = await prisma.sharedReminder.update({
      where: { id: reminder.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.scheduledAt !== undefined ? { scheduledAt: new Date(body.scheduledAt) } : {}),
        ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
        ...(body.recurrence !== undefined ? { recurrence: body.recurrence ? (body.recurrence as object) : Prisma.DbNull } : {}),
        version: { increment: 1 },
      },
    });
    await logActivity(prisma, member.spaceId, userId, 'shared_reminder_updated', 'shared_reminder', reminder.id, { title: updated.title });
    return dataResponse(res, await reminderRow(updated));
  }),
);

togetherRouter.get(
  '/spaces/:id/calendar',
  asyncHandler(async (req, res) => {
    const member = await requireMember(String(req.params.id), req.user!.userId);
    const from = firstParam(req.query.from);
    const to = firstParam(req.query.to);
    const fromDate = from && DATE_RE.test(from) ? new Date(`${from}T00:00:00.000Z`) : new Date(Date.now() - 30 * 86400000);
    const toDate = to && DATE_RE.test(to) ? new Date(`${to}T23:59:59.999Z`) : new Date(Date.now() + 90 * 86400000);
    const [reminders, tasks, habits] = await Promise.all([
      prisma.sharedReminder.findMany({ where: { spaceId: member.spaceId, cancelledAt: null, scheduledAt: { gte: fromDate, lte: toDate } }, orderBy: { scheduledAt: 'asc' } }),
      prisma.sharedTask.findMany({ where: { spaceId: member.spaceId, deletedAt: null, dueAt: { gte: fromDate, lte: toDate } }, orderBy: { dueAt: 'asc' } }),
      prisma.sharedHabit.findMany({ where: { spaceId: member.spaceId, archivedAt: null } }),
    ]);
    const events = [
      ...(await Promise.all(reminders.map(async (r) => ({ id: r.id, kind: 'reminder', date: r.scheduledAt.toISOString(), title: r.title, data: await reminderRow(r) })))),
      ...(await taskRows(tasks)).map((t) => ({ id: t.id, kind: 'task', date: t.dueAt?.toISOString() ?? t.createdAt.toISOString(), title: t.title, data: t })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    return dataResponse(res, { events, habits: habits.map((h) => ({ id: h.id, title: h.title, schedule: h.schedule, timezone: h.timezone })) });
  }),
);

// ───────────────────────────── Shared progress, activity & reactions ─────────────────────────────

togetherRouter.get(
  '/spaces/:id/progress',
  asyncHandler(async (req, res) => {
    const member = await requireMember(String(req.params.id), req.user!.userId);
    const [goals, tasks, habits, habitLogs] = await Promise.all([
      prisma.sharedGoal.findMany({ where: { spaceId: member.spaceId, archivedAt: null } }),
      prisma.sharedTask.findMany({ where: { spaceId: member.spaceId, deletedAt: null, status: { not: 'archived' } } }),
      prisma.sharedHabit.findMany({ where: { spaceId: member.spaceId, archivedAt: null } }),
      prisma.sharedHabitLog.findMany({ where: { habit: { spaceId: member.spaceId }, completed: true } }),
    ]);
    const names = await getUserNames((await activeSpaceMembers(member.spaceId)).map((m) => m.userId));
    const goalsWith = await Promise.all(goals.map(goalWithProgress));
    const perMember = Array.from(names.entries()).map(([uid, info]) => ({
      userId: uid,
      displayName: info.displayName,
      completedTasks: tasks.filter((t) => t.status === 'completed' && t.completedBy === uid).length,
      habitCheckins: habitLogs.filter((l) => l.userId === uid).length,
    }));
    const completedGoals = goalsWith.filter((g) => g.status === 'completed').length;
    return dataResponse(res, {
      goals: goalsWith,
      tasks: { total: tasks.length, open: tasks.filter((t) => t.status === 'open').length, completed: tasks.filter((t) => t.status === 'completed').length },
      habits: habits.map((h) => ({ id: h.id, title: h.title })),
      members: perMember,
      completedGoals,
    });
  }),
);

togetherRouter.get(
  '/spaces/:id/activity',
  asyncHandler(async (req, res) => {
    const member = await requireMember(String(req.params.id), req.user!.userId);
    const take = Math.min(50, Math.max(1, Number.parseInt(firstParam(req.query.limit) ?? '30', 10) || 30));
    const rows = await prisma.sharedActivity.findMany({
      where: { spaceId: member.spaceId },
      orderBy: { createdAt: 'desc' },
      take,
      include: { reactions: true },
    });
    const names = await getUserNames(rows.flatMap((r) => [r.actorId, ...r.reactions.map((x) => x.actorId)]));
    return dataResponse(
      res,
      rows.map((r) => ({
        ...r,
        actorName: names.get(r.actorId)?.displayName ?? 'LifePilot user',
        reactions: r.reactions.map((x) => ({ ...x, actorName: names.get(x.actorId)?.displayName ?? 'LifePilot user', mine: x.actorId === req.user!.userId })),
      })),
    );
  }),
);

togetherRouter.post(
  '/shared-activity/:id/reactions',
  asyncHandler(async (req, res) => {
    const body = validate(reactionCreateSchema, req.body);
    const userId = req.user!.userId;
    const activity = await prisma.sharedActivity.findUnique({ where: { id: String(req.params.id) } });
    if (!activity) throw notFound('Activity');
    await requireMember(activity.spaceId, userId);
    const reaction = await prisma.reaction.upsert({
      where: { activityId_actorId_type: { activityId: activity.id, actorId: userId, type: body.type } },
      create: { activityId: activity.id, actorId: userId, type: body.type },
      update: {},
    });
    return dataResponse(res, reaction, 201);
  }),
);

// ───────────────────────────── Reports ─────────────────────────────

togetherRouter.post(
  '/reports',
  asyncHandler(async (req, res) => {
    const body = validate(reportCreateSchema, req.body);
    const userId = req.user!.userId;
    if (body.subjectId === userId) throw badRequest('You cannot report yourself.');
    const subject = await prisma.profile.findUnique({ where: { userId: body.subjectId } });
    if (!subject) throw notFound('User');
    const dayAgo = new Date(Date.now() - 86400000);
    const recent = await prisma.report.count({ where: { reporterId: userId, createdAt: { gte: dayAgo } } });
    if (recent >= 5) throw conflict(errorCodes.CONFLICT, 'You have reached the daily report limit.');
    const report = await prisma.report.create({
      data: { reporterId: userId, subjectId: body.subjectId, reason: body.reason, details: body.details, resourceType: body.resourceType ?? null, resourceId: body.resourceId ?? null },
    });
    return dataResponse(res, { id: report.id, status: report.status, createdAt: report.createdAt, message: 'Thank you. Our safety team will review this report.' }, 201);
  }),
);

export { addDays, nextReminderFromRecurrence };
