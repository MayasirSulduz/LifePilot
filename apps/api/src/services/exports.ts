import { prisma } from '../lib/prisma';
import { exportContentType, putObjectBuffer } from '../lib/storage';

function csvEscape(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\r\n')}\r\n`;
}

export async function buildFullExport(userId: string) {
  const [
    profile,
    preference,
    aiPreference,
    categories,
    transactions,
    budgets,
    savingsGoals,
    savingsContributions,
    subscriptions,
    tasks,
    focusSessions,
    habits,
    habitVersions,
    habitLogs,
    goals,
    milestones,
    goalLogs,
    skills,
    roadmapItems,
    learningLogs,
    notes,
    bookmarks,
    snippets,
    documentCategories,
    documents,
    aiConversations,
    aiMessages,
    aiActions,
    achievements,
    reminders,
    notifications,
    feedback,
    referralCode,
    referrals,
    friendRequests,
    friendships,
    memberships,
    sharedGoals,
    goalContributions,
    sharedTasks,
    sharedHabits,
    sharedHabitMembers,
    sharedHabitLogs,
    sharedReminders,
    reminderRecipients,
  ] = await Promise.all([
    prisma.profile.findUnique({ where: { userId }, select: { displayName: true, timezone: true, currency: true, onboardingCompletedAt: true, createdAt: true } }),
    prisma.preference.findUnique({ where: { userId } }),
    prisma.aiPreference.findUnique({ where: { userId } }),
    prisma.category.findMany({ where: { userId } }),
    prisma.transaction.findMany({ where: { userId, deletedAt: null }, include: { category: { select: { name: true, type: true } } } }),
    prisma.budget.findMany({ where: { userId }, include: { category: { select: { name: true } } } }),
    prisma.savingsGoal.findMany({ where: { userId, deletedAt: null } }),
    prisma.savingsContribution.findMany({ where: { userId } }),
    prisma.subscription.findMany({ where: { userId } }),
    prisma.task.findMany({ where: { userId, deletedAt: null }, include: { subtasks: true } }),
    prisma.focusSession.findMany({ where: { userId } }),
    prisma.habit.findMany({ where: { userId, deletedAt: null } }),
    prisma.habitScheduleVersion.findMany({ where: { userId } }),
    prisma.habitLog.findMany({ where: { userId } }),
    prisma.goal.findMany({ where: { userId, deletedAt: null } }),
    prisma.milestone.findMany({ where: { userId } }),
    prisma.goalLog.findMany({ where: { userId, deletedAt: null } }),
    prisma.skill.findMany({ where: { userId } }),
    prisma.roadmapItem.findMany({ where: { userId, deletedAt: null } }),
    prisma.learningLog.findMany({ where: { userId, deletedAt: null } }),
    prisma.note.findMany({ where: { userId, deletedAt: null } }),
    prisma.bookmark.findMany({ where: { userId, deletedAt: null } }),
    prisma.snippet.findMany({ where: { userId, deletedAt: null } }),
    prisma.documentCategory.findMany({ where: { userId } }),
    prisma.document.findMany({
      where: { userId, deletedAt: null },
      select: { id: true, name: true, mime: true, sizeBytes: true, categoryId: true, scanStatus: true, expiryDate: true, uploadedAt: true },
    }),
    prisma.aiConversation.findMany({ where: { userId, deletedAt: null } }),
    prisma.aiMessage.findMany({ where: { userId } }),
    prisma.aiAction.findMany({ where: { userId } }),
    prisma.achievement.findMany({ where: { userId }, include: { badge: { select: { key: true, name: true } } } }),
    prisma.reminder.findMany({ where: { userId, deletedAt: null } }),
    prisma.notification.findMany({ where: { userId } }),
    prisma.feedback.findMany({ where: { userId } }),
    prisma.referralCode.findUnique({ where: { userId } }),
    prisma.referral.findMany({ where: { OR: [{ inviterId: userId }, { inviteeId: userId }] } }),
    prisma.friendRequest.findMany({ where: { OR: [{ senderId: userId }, { recipientId: userId }] } }),
    prisma.friendship.findMany({ where: { OR: [{ userLowId: userId }, { userHighId: userId }] } }),
    prisma.spaceMember.findMany({ where: { userId } }),
    prisma.sharedGoal.findMany({ where: { createdBy: userId } }),
    prisma.goalContribution.findMany({ where: { userId } }),
    prisma.sharedTask.findMany({ where: { createdBy: userId, deletedAt: null } }),
    prisma.sharedHabit.findMany({ where: { createdBy: userId } }),
    prisma.sharedHabitMember.findMany({ where: { userId } }),
    prisma.sharedHabitLog.findMany({ where: { userId } }),
    prisma.sharedReminder.findMany({ where: { createdBy: userId } }),
    prisma.reminderRecipient.findMany({ where: { userId } }),
  ]);

  return {
    exportVersion: 1,
    generatedAt: new Date().toISOString(),
    note: 'Vault document bytes are not embedded in this JSON export; document metadata is included. Download individual vault files from the app before deleting your account.',
    account: { profile, preferences: preference, aiPreferences: aiPreference },
    tasks: { tasks, focusSessions },
    finance: { categories, transactions, budgets, savingsGoals, savingsContributions, subscriptions },
    habits: { habits, scheduleVersions: habitVersions, logs: habitLogs },
    goals: { goals, milestones, logs: goalLogs },
    learning: { skills, roadmapItems, learningLogs },
    secondBrain: { notes, bookmarks, snippets },
    vault: { documentCategories, documents },
    ai: { conversations: aiConversations, messages: aiMessages, actions: aiActions },
    achievements,
    reminders: { reminders, notifications },
    support: { feedback },
    together: {
      referralCode,
      referrals,
      friendRequests,
      friendships,
      memberships,
      sharedGoals,
      goalContributions,
      sharedTasks,
      sharedHabits,
      sharedHabitMembers,
      sharedHabitLogs,
      sharedReminders,
      reminderRecipients,
    },
  };
}

function parseFilters(filters: unknown): { from?: string; to?: string } {
  if (!filters || typeof filters !== 'object') return {};
  const obj = filters as { from?: unknown; to?: unknown };
  return {
    from: typeof obj.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.from) ? obj.from : undefined,
    to: typeof obj.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.to) ? obj.to : undefined,
  };
}

export async function processExport(exportId: string): Promise<void> {
  const record = await prisma.export.findUnique({ where: { id: exportId } });
  if (!record || record.status === 'ready' || record.status === 'expired') return;
  await prisma.export.update({ where: { id: record.id }, data: { status: 'processing', startedAt: new Date(), errorCode: null, version: { increment: 1 } } });
  try {
    let content: Buffer;
    let extension: string;
    if (record.type === 'full') {
      const data = await buildFullExport(record.userId);
      content = Buffer.from(JSON.stringify(data, null, 2), 'utf8');
      extension = 'json';
    } else {
      const filters = parseFilters(record.filters);
      const transactions = await prisma.transaction.findMany({
        where: {
          userId: record.userId,
          deletedAt: null,
          ...(filters.from || filters.to
            ? {
                occurredOn: {
                  ...(filters.from ? { gte: new Date(`${filters.from}T00:00:00.000Z`) } : {}),
                  ...(filters.to ? { lte: new Date(`${filters.to}T00:00:00.000Z`) } : {}),
                },
              }
            : {}),
        },
        include: { category: { select: { name: true } } },
        orderBy: [{ occurredOn: 'asc' }, { createdAt: 'asc' }],
      });
      if (record.type === 'transactions_csv') {
        content = Buffer.from(
          toCsv(
            ['date', 'type', 'category', 'amount', 'note', 'payment_method'],
            transactions.map((t) => [t.occurredOn.toISOString().slice(0, 10), t.type, t.category.name, Number(t.amount).toFixed(2), t.note ?? '', t.paymentMethod ?? '']),
          ),
          'utf8',
        );
        extension = 'csv';
      } else {
        const map = new Map<string, { month: string; type: string; category: string; total: number }>();
        for (const t of transactions) {
          const month = t.occurredOn.toISOString().slice(0, 7);
          const key = `${month}:${t.type}:${t.category.name}`;
          const existing = map.get(key) ?? { month, type: t.type, category: t.category.name, total: 0 };
          existing.total += Number(t.amount);
          map.set(key, existing);
        }
        content = Buffer.from(
          toCsv(['month', 'type', 'category', 'total'], Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month) || a.category.localeCompare(b.category)).map((r) => [r.month, r.type, r.category, r.total.toFixed(2)])),
          'utf8',
        );
        extension = 'csv';
      }
    }
    const objectKey = `exports/${record.userId}/${record.id}.${extension}`;
    await putObjectBuffer(objectKey, content, exportContentType(record.type));
    await prisma.export.update({
      where: { id: record.id },
      data: {
        status: 'ready',
        objectKey,
        completedAt: new Date(),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        version: { increment: 1 },
      },
    });
  } catch {
    await prisma.export.update({ where: { id: record.id }, data: { status: 'failed', errorCode: 'EXPORT_GENERATION_FAILED', version: { increment: 1 } } });
  }
}
