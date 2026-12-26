import type { Prisma } from '@prisma/client';
import { addDays, isScheduledOn, type Recurrence } from '@lifepilot/shared';
import { env } from '../config/env';
import { prisma } from './prisma';
import { localDateInTimezone, zonedDateTimeToUtc } from './time';
import { processExport } from '../services/exports';
import { purgeAccount } from '../services/purge';
import { scanDocument } from '../modules/vault';

type QuietHours = { enabled: boolean; start: string; end: string };

function localMinutes(instant: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instant);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    return hour * 60 + minute;
  } catch {
    return instant.getUTCHours() * 60 + instant.getUTCMinutes();
  }
}

function parseHHmm(value: string): number {
  const [h, m] = value.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function quietHoursUntil(quiet: QuietHours | null | undefined, timezone: string, now: Date): Date | null {
  if (!quiet?.enabled) return null;
  const start = parseHHmm(quiet.start);
  const end = parseHHmm(quiet.end);
  if (start === end) return null;
  const current = localMinutes(now, timezone);
  const inQuiet = start < end ? current >= start && current < end : current >= start || current < end;
  if (!inQuiet) return null;
  const today = localDateInTimezone(now, timezone);
  const endToday = zonedDateTimeToUtc(today, quiet.end, timezone);
  if (start < end) return endToday > now ? endToday : new Date(now.getTime() + 60000);
  // Overnight quiet window: if we're in the evening portion, quiet ends tomorrow.
  return current >= start ? new Date(endToday.getTime() + 24 * 60 * 60 * 1000) : endToday > now ? endToday : new Date(now.getTime() + 60000);
}

export function nextReminderOccurrence(scheduledAt: Date, recurrence: Recurrence | null | undefined, timezone: string): Date | null {
  if (!recurrence) return null;
  const localDate = localDateInTimezone(scheduledAt, timezone);
  const localTimeMinutes = localMinutes(scheduledAt, timezone);
  const time = `${String(Math.floor(localTimeMinutes / 60)).padStart(2, '0')}:${String(localTimeMinutes % 60).padStart(2, '0')}`;
  for (let i = 1; i <= 800; i += 1) {
    const candidate = addDays(localDate, i);
    if (recurrence.endDate && candidate > recurrence.endDate) return null;
    if (isScheduledOn(recurrence, candidate, localDate)) return zonedDateTimeToUtc(candidate, time, timezone);
    if (i > 400 && !recurrence.endDate) break;
  }
  return null;
}

async function sendExpoPush(tokens: string[], title: string, body: string, data: Record<string, unknown>) {
  if (tokens.length === 0) return;
  const messages = tokens.slice(0, 100).map((to) => ({ to, title, body, data, sound: 'default' }));
  try {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
  } catch {
    // Push delivery is best-effort; the in-app notification is already persisted.
  }
}

async function pushTokensFor(userIds: string[], category: 'reminders' | 'together'): Promise<string[]> {
  const tokens = await prisma.pushToken.findMany({ where: { userId: { in: userIds }, enabled: true }, select: { userId: true, token: true } });
  const prefs = await prisma.preference.findMany({ where: { userId: { in: userIds } }, select: { userId: true, notificationPrefs: true } });
  const prefMap = new Map(prefs.map((p) => [p.userId, (p.notificationPrefs ?? {}) as Record<string, boolean>]));
  return tokens.filter((t) => prefMap.get(t.userId)?.[category] !== false).map((t) => t.token);
}

async function deliverReminder(payload: { reminderId: string; scheduledAt: string }): Promise<Date | void> {
  const expected = payload.scheduledAt;
  const reminder = await prisma.reminder.findFirst({ where: { id: payload.reminderId, deletedAt: null } });
  if (!reminder || !reminder.enabled || reminder.scheduledAt.toISOString() !== expected) return;
  const [profile, prefs] = await Promise.all([
    prisma.profile.findUnique({ where: { userId: reminder.userId } }),
    prisma.preference.findUnique({ where: { userId: reminder.userId } }),
  ]);
  const timezone = reminder.timezone || profile?.timezone || 'Asia/Kolkata';
  const deferUntil = quietHoursUntil((prefs?.quietHours ?? null) as QuietHours | null, timezone, new Date());
  if (deferUntil) return deferUntil;

  await prisma.notification.create({
    data: {
      userId: reminder.userId,
      type: 'reminder',
      title: `Reminder: ${reminder.title}`,
      body: `Scheduled for ${reminder.scheduledAt.toISOString()}`,
      targetType: reminder.targetType ?? 'reminder',
      targetId: reminder.targetId ?? reminder.id,
      data: { reminderId: reminder.id, targetType: reminder.targetType, targetId: reminder.targetId },
    },
  });
  const tokens = await pushTokensFor([reminder.userId], 'reminders');
  await sendExpoPush(tokens, `Reminder: ${reminder.title}`, 'Tap to open LifePilot.', { reminderId: reminder.id, screen: 'reminders' });

  const next = nextReminderOccurrence(reminder.scheduledAt, reminder.recurrence as Recurrence | null, timezone);
  if (next) {
    await prisma.reminder.update({ where: { id: reminder.id }, data: { scheduledAt: next, version: { increment: 1 } } });
  } else {
    await prisma.reminder.update({ where: { id: reminder.id }, data: { enabled: false, version: { increment: 1 } } });
  }
}

async function deliverSharedReminder(payload: { reminderId: string; scheduledAt: string }): Promise<Date | void> {
  const reminder = await prisma.sharedReminder.findUnique({ where: { id: payload.reminderId }, include: { recipients: true } });
  if (!reminder || reminder.cancelledAt || reminder.scheduledAt.toISOString() !== payload.scheduledAt) return;
  const now = new Date();
  const recipients = reminder.recipients.filter((r) => r.consent === 'accepted' && r.deliveryStatus !== 'delivered');
  const timezone = reminder.timezone;
  if (recipients.length > 0) {
    const deferredUntil: Date[] = [];
    const recipientContext = await Promise.all(recipients.map(async (recipient) => {
      const [prefs, profile] = await Promise.all([
        prisma.preference.findUnique({ where: { userId: recipient.userId } }),
        prisma.profile.findUnique({ where: { userId: recipient.userId } }),
      ]);
      const defer = quietHoursUntil((prefs?.quietHours ?? null) as QuietHours | null, profile?.timezone ?? timezone, now);
      if (defer) deferredUntil.push(defer);
      return { recipient, defer };
    }));
    // Defer the whole occurrence until every accepted recipient is outside quiet hours, so a one-off
    // reminder is not silently skipped for someone who is asleep while the other person is awake.
    if (deferredUntil.length > 0) return new Date(Math.max(...deferredUntil.map((d) => d.getTime())));
    for (const { recipient } of recipientContext) {
      await prisma.notification.create({
        data: {
          userId: recipient.userId,
          type: 'shared_reminder',
          title: `Shared reminder: ${reminder.title}`,
          body: 'A reminder from your Together space is due.',
          targetType: 'shared_reminder',
          targetId: reminder.id,
          data: { sharedReminderId: reminder.id, spaceId: reminder.spaceId },
        },
      });
      await prisma.reminderRecipient.update({ where: { id: recipient.id }, data: { deliveryStatus: 'delivered' } });
    }
    const tokens = await pushTokensFor(recipients.map((r) => r.userId), 'reminders');
    await sendExpoPush(tokens, `Shared reminder: ${reminder.title}`, 'A reminder from your Together space is due.', { sharedReminderId: reminder.id, screen: 'together' });
  }
  // Do not finalize a one-off shared reminder while some recipients have not yet accepted or declined;
  // pending recipients must still get a chance to respond before the occurrence is cancelled.
  if (reminder.recipients.some((r) => r.consent === 'pending')) return;
  const next = nextReminderOccurrence(reminder.scheduledAt, reminder.recurrence as Recurrence | null, timezone);
  if (next) {
    await prisma.$transaction([
      prisma.sharedReminder.update({ where: { id: reminder.id }, data: { scheduledAt: next, version: { increment: 1 } } }),
      prisma.reminderRecipient.updateMany({ where: { reminderId: reminder.id }, data: { deliveryStatus: null } }),
    ]);
  } else {
    await prisma.sharedReminder.update({ where: { id: reminder.id }, data: { cancelledAt: new Date(), version: { increment: 1 } } });
  }
}

async function purgeExpiredAiHistory(): Promise<void> {
  const prefs = await prisma.aiPreference.findMany({ select: { userId: true, historyRetentionDays: true } });
  const now = Date.now();
  for (const pref of prefs) {
    const cutoff = new Date(now - (pref.historyRetentionDays || env.aiRetentionDays) * 24 * 60 * 60 * 1000);
    await prisma.aiMessage.deleteMany({ where: { userId: pref.userId, createdAt: { lt: cutoff } } });
    await prisma.aiAction.deleteMany({ where: { userId: pref.userId, createdAt: { lt: cutoff }, status: { in: ['proposed', 'cancelled', 'expired', 'failed'] } } });
  }
}

export async function enqueueDueReminders(now = new Date()): Promise<void> {
  const [personal, shared] = await Promise.all([
    prisma.reminder.findMany({ where: { enabled: true, deletedAt: null, scheduledAt: { lte: now } }, take: 200 }),
    prisma.sharedReminder.findMany({ where: { cancelledAt: null, scheduledAt: { lte: now } }, take: 200, include: { recipients: true } }),
  ]);
  const jobs: Array<{ type: string; dedupeKey: string; payload: Prisma.InputJsonValue }> = [];
  for (const reminder of personal) {
    jobs.push({
      type: 'deliver_reminder',
      dedupeKey: `reminder_deliver:${reminder.id}:${reminder.scheduledAt.toISOString()}`,
      payload: { reminderId: reminder.id, scheduledAt: reminder.scheduledAt.toISOString() },
    });
  }
  for (const reminder of shared) {
    if (!reminder.recipients.some((r) => r.consent === 'accepted')) continue;
    jobs.push({
      type: 'deliver_shared_reminder',
      dedupeKey: `shared_reminder_deliver:${reminder.id}:${reminder.scheduledAt.toISOString()}`,
      payload: { reminderId: reminder.id, scheduledAt: reminder.scheduledAt.toISOString() },
    });
  }
  if (jobs.length > 0) await prisma.job.createMany({ data: jobs, skipDuplicates: true });

  // Daily housekeeping jobs
  const dayKey = now.toISOString().slice(0, 10);
  await prisma.job.createMany({
    data: [{ type: 'purge_expired_ai', dedupeKey: `purge_expired_ai:${dayKey}`, payload: {} }],
    skipDuplicates: true,
  });
}

export async function runJob(job: { id: string; type: string; payload: unknown; attempts: number }): Promise<Date | void> {
  const payload = (job.payload && typeof job.payload === 'object' ? job.payload : {}) as Record<string, unknown>;
  switch (job.type) {
    case 'process_export':
      await processExport(String(payload.exportId));
      return;
    case 'scan_document':
      await scanDocument(String(payload.documentId));
      return;
    case 'deliver_reminder':
      return deliverReminder(payload as { reminderId: string; scheduledAt: string });
    case 'deliver_shared_reminder':
      return deliverSharedReminder(payload as { reminderId: string; scheduledAt: string });
    case 'purge_account':
      await purgeAccount(String(payload.userId));
      return;
    case 'purge_expired_ai':
      await purgeExpiredAiHistory();
      return;
    default:
      throw new Error(`Unknown job type: ${job.type}`);
  }
}

export async function processJobs(batchSize = 10): Promise<number> {
  const now = new Date();
  const jobs = await prisma.job.findMany({ where: { status: 'queued', runAt: { lte: now } }, orderBy: { runAt: 'asc' }, take: batchSize });
  let processed = 0;
  for (const job of jobs) {
    const claimed = await prisma.job.updateMany({
      where: { id: job.id, status: 'queued' },
      data: { status: 'running', lockedAt: new Date(), attempts: { increment: 1 }, lastError: null },
    });
    if (claimed.count === 0) continue;
    processed += 1;
    const attempts = job.attempts + 1;
    try {
      const deferUntil = await runJob(job);
      if (deferUntil) {
        await prisma.job.update({ where: { id: job.id }, data: { status: 'queued', runAt: deferUntil, attempts: job.attempts, lockedAt: null } });
      } else {
        await prisma.job.update({ where: { id: job.id }, data: { status: 'succeeded', lockedAt: null, runAt: new Date() } });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 1000) : String(error);
      const dead = attempts >= 5;
      await prisma.job.update({
        where: { id: job.id },
        data: {
          status: dead ? 'dead' : 'queued',
          lastError: message,
          lockedAt: null,
          runAt: new Date(Date.now() + Math.min(3600, attempts * attempts * 10) * 1000),
        },
      });
    }
  }
  return processed;
}

export async function runWorkerOnce(): Promise<{ processed: number }> {
  await enqueueDueReminders();
  const processed = await processJobs();
  return { processed };
}

export async function startWorker(): Promise<void> {
  let stopping = false;
  let timer: NodeJS.Timeout | null = null;
  const tick = async () => {
    if (stopping) return;
    try {
      await runWorkerOnce();
    } catch (error) {
      console.error('[worker] poll failed', error);
    }
    if (!stopping) timer = setTimeout(tick, env.workerPollMs);
  };
  const stop = () => {
    stopping = true;
    if (timer) clearTimeout(timer);
    void prisma.$disconnect().finally(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  console.log(`[worker] started (poll ${env.workerPollMs}ms)`);
  await tick();
}
