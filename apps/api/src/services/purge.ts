import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { deleteObject } from '../lib/storage';

/**
 * Hard-purges all data belonging to a deleted account after the 30-day grace period.
 * Rows that are intentionally kept for safety/moderation (reports) contain no profile link.
 */
export async function purgeAccount(userId: string): Promise<void> {
  const [documents, exports] = await Promise.all([
    prisma.document.findMany({ where: { userId }, select: { objectKey: true } }),
    prisma.export.findMany({ where: { userId }, select: { objectKey: true } }),
  ]);
  const ownedSpaces = await prisma.space.findMany({ where: { ownerId: userId }, select: { id: true } });
  const ownedSpaceIds = ownedSpaces.map((s) => s.id);

  await prisma.$transaction(
    async (tx) => {
      await tx.mutationKey.deleteMany({ where: { userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.pushToken.deleteMany({ where: { userId } });
      await tx.legalAcceptance.deleteMany({ where: { userId } });
      await tx.feedback.deleteMany({ where: { userId } });
      await tx.export.deleteMany({ where: { userId } });
      await tx.achievement.deleteMany({ where: { userId } });

      await tx.subtask.deleteMany({ where: { userId } });
      await tx.focusSession.deleteMany({ where: { userId } });
      await tx.task.deleteMany({ where: { userId } });

      await tx.transaction.deleteMany({ where: { userId } });
      await tx.budget.deleteMany({ where: { userId } });
      await tx.savingsContribution.deleteMany({ where: { userId } });
      await tx.savingsGoal.deleteMany({ where: { userId } });
      await tx.subscription.deleteMany({ where: { userId } });
      await tx.category.deleteMany({ where: { userId } });

      await tx.habitLog.deleteMany({ where: { userId } });
      await tx.habitScheduleVersion.deleteMany({ where: { userId } });
      await tx.habit.deleteMany({ where: { userId } });

      await tx.goalLog.deleteMany({ where: { userId } });
      await tx.milestone.deleteMany({ where: { userId } });
      await tx.goal.deleteMany({ where: { userId } });

      await tx.learningLog.deleteMany({ where: { userId } });
      await tx.roadmapItem.deleteMany({ where: { userId } });
      await tx.skill.deleteMany({ where: { userId } });

      await tx.note.deleteMany({ where: { userId } });
      await tx.bookmark.deleteMany({ where: { userId } });
      await tx.snippet.deleteMany({ where: { userId } });

      await tx.document.deleteMany({ where: { userId } });
      await tx.documentCategory.deleteMany({ where: { userId } });

      await tx.aiAction.deleteMany({ where: { userId } });
      await tx.aiMessage.deleteMany({ where: { userId } });
      await tx.aiConversation.deleteMany({ where: { userId } });
      await tx.aiPreference.deleteMany({ where: { userId } });

      await tx.reminder.deleteMany({ where: { userId } });

      // Together data
      await tx.reaction.deleteMany({ where: { actorId: userId } });
      await tx.sharedActivity.deleteMany({ where: { actorId: userId } });
      await tx.reminderRecipient.deleteMany({ where: { userId } });
      await tx.sharedReminder.deleteMany({ where: { createdBy: userId } });
      await tx.sharedHabitLog.deleteMany({ where: { userId } });
      await tx.sharedHabitMember.deleteMany({ where: { userId } });
      await tx.sharedHabit.deleteMany({ where: { createdBy: userId } });
      await tx.goalContribution.deleteMany({ where: { userId } });
      await tx.sharedGoal.deleteMany({ where: { createdBy: userId } });
      await tx.sharedTask.deleteMany({ where: { createdBy: userId, spaceId: { notIn: ownedSpaceIds } } });
      if (ownedSpaceIds.length > 0) {
        await tx.reaction.deleteMany({ where: { activity: { spaceId: { in: ownedSpaceIds } } } });
        await tx.sharedActivity.deleteMany({ where: { spaceId: { in: ownedSpaceIds } } });
        await tx.reminderRecipient.deleteMany({ where: { reminder: { spaceId: { in: ownedSpaceIds } } } });
        await tx.sharedReminder.deleteMany({ where: { spaceId: { in: ownedSpaceIds } } });
        await tx.sharedHabitLog.deleteMany({ where: { habit: { spaceId: { in: ownedSpaceIds } } } });
        await tx.sharedHabitMember.deleteMany({ where: { habit: { spaceId: { in: ownedSpaceIds } } } });
        await tx.sharedHabit.deleteMany({ where: { spaceId: { in: ownedSpaceIds } } });
        await tx.goalContribution.deleteMany({ where: { goal: { spaceId: { in: ownedSpaceIds } } } });
        await tx.sharedGoal.deleteMany({ where: { spaceId: { in: ownedSpaceIds } } });
        await tx.sharedTask.deleteMany({ where: { spaceId: { in: ownedSpaceIds } } });
        await tx.spaceMember.deleteMany({ where: { spaceId: { in: ownedSpaceIds } } });
        await tx.space.deleteMany({ where: { id: { in: ownedSpaceIds } } });
      }
      await tx.spaceMember.deleteMany({ where: { userId } });
      await tx.referral.deleteMany({ where: { OR: [{ inviterId: userId }, { inviteeId: userId }] } });
      await tx.referralCode.deleteMany({ where: { userId } });
      await tx.friendRequest.deleteMany({ where: { OR: [{ senderId: userId }, { recipientId: userId }] } });
      await tx.friendship.deleteMany({ where: { OR: [{ userLowId: userId }, { userHighId: userId }] } });
      await tx.block.deleteMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] } });

      await tx.preference.deleteMany({ where: { userId } });
      await tx.profile.deleteMany({ where: { userId } });
    },
    { timeout: 30_000 },
  );

  await Promise.all([
    ...documents.map((d) => deleteObject(d.objectKey).catch(() => undefined)),
    ...exports.filter((e) => e.objectKey).map((e) => deleteObject(e.objectKey!).catch(() => undefined)),
  ]);

  if (env.authMode === 'supabase' && env.supabaseUrl && env.supabaseServiceRoleKey) {
    try {
      const admin = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
      await admin.auth.admin.deleteUser(userId);
    } catch {
      // The account was already banned at deletion request; auth cleanup can be retried operationally.
    }
  }
}
