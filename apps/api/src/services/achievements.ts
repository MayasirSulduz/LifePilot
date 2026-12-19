import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';

export type AchievementEvent =
  | 'task_completed'
  | 'transaction_created'
  | 'budget_created'
  | 'habit_created'
  | 'habit_streak'
  | 'goal_created'
  | 'focus_completed'
  | 'note_created'
  | 'learning_logged'
  | 'friend_accepted'
  | 'ai_message_sent';

async function metricFor(userId: string, event: AchievementEvent, context: { value?: number } = {}): Promise<number> {
  switch (event) {
    case 'task_completed':
      return prisma.task.count({ where: { userId, status: 'completed', deletedAt: null } });
    case 'transaction_created':
      return prisma.transaction.count({ where: { userId, deletedAt: null } });
    case 'budget_created':
      return prisma.budget.count({ where: { userId } });
    case 'habit_created':
      return prisma.habit.count({ where: { userId, deletedAt: null } });
    case 'habit_streak':
      return context.value ?? 0;
    case 'goal_created':
      return prisma.goal.count({ where: { userId, deletedAt: null } });
    case 'focus_completed':
      return prisma.focusSession.count({ where: { userId, status: 'completed' } });
    case 'note_created':
      return prisma.note.count({ where: { userId, deletedAt: null } });
    case 'learning_logged':
      return prisma.learningLog.count({ where: { userId, deletedAt: null } });
    case 'friend_accepted':
      return prisma.friendship.count({ where: { status: 'active', OR: [{ userLowId: userId }, { userHighId: userId }] } });
    case 'ai_message_sent':
      return prisma.aiMessage.count({ where: { userId, role: 'user' } });
    default:
      return 0;
  }
}

export async function evaluateAchievements(
  userId: string,
  event: AchievementEvent,
  context: { value?: number } = {},
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  const badges = await db.badge.findMany({ where: { active: true } });
  const candidates = badges.filter((badge) => (badge.criteria as { event?: string } | null)?.event === event);
  if (candidates.length === 0) return [];
  const metric = context.value !== undefined && event === 'habit_streak' ? context.value : await metricFor(userId, event, context);
  const newlyEarned: Array<{ id: string; badgeKey: string; name: string }> = [];

  for (const badge of candidates) {
    const criteria = badge.criteria as { threshold?: number; event?: string };
    const threshold = criteria.threshold ?? 1;
    if (metric < threshold) continue;
    const exists = await db.achievement.findUnique({ where: { userId_eventKey: { userId, eventKey: badge.key } } });
    if (exists) continue;
    try {
      const achievement = await db.achievement.create({
        data: { userId, badgeId: badge.id, eventKey: badge.key },
      });
      await db.notification.create({
        data: {
          userId,
          type: 'achievement',
          title: `Badge earned: ${badge.name}`,
          body: badge.description,
          targetType: 'achievement',
          targetId: achievement.id,
          data: { badgeKey: badge.key },
        },
      });
      newlyEarned.push({ id: achievement.id, badgeKey: badge.key, name: badge.name });
    } catch {
      // A concurrent request awarded the same badge first.
    }
  }
  return newlyEarned;
}
