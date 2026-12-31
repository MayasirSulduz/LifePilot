import { z } from 'zod';

export const uuid = z.string().uuid();
export const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
export const monthKey = z.string().regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM');
export const money = z.union([z.number(), z.string()]).transform((v) => (typeof v === 'number' ? v : Number(v))).refine((n) => Number.isFinite(n), 'Invalid amount');
export const positiveMoney = money
  .refine((n) => n > 0, 'Amount must be greater than zero')
  .refine((n) => n <= 1_000_000_000, 'Amount is too large');
export const idParams = z.object({ id: uuid });

export const paginationQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const dateRangeQuery = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
});

export const recurrenceSchema = z.object({
  frequency: z.enum(['daily', 'weekly', 'monthly']),
  interval: z.number().int().min(1).max(12).default(1),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
  endDate: dateOnly.optional(),
});
export type Recurrence = z.infer<typeof recurrenceSchema>;

export const taskCreateSchema = z.object({
  id: uuid.optional(),
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: z.string().max(4000).optional().nullable(),
  dueAt: z.string().datetime().optional().nullable(),
  dueOn: dateOnly.optional().nullable(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  status: z.enum(['open', 'completed', 'archived']).default('open'),
  recurrence: recurrenceSchema.nullable().optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export const taskUpdateSchema = taskCreateSchema.partial().extend({ expectedVersion: z.number().int().positive() });

export const subtaskCreateSchema = z.object({
  id: uuid.optional(),
  title: z.string().trim().min(1).max(200),
  position: z.number().int().min(0).default(0),
});
export const subtaskUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  completed: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

export const focusStartSchema = z.object({
  id: uuid.optional(),
  taskId: uuid.optional().nullable(),
  startedAt: z.string().datetime().optional(),
  elapsedSeconds: z.number().int().min(0).default(0),
  endedAt: z.string().datetime().optional().nullable(),
  status: z.enum(['running', 'paused', 'completed', 'cancelled']).optional(),
});
export const focusUpdateSchema = z.object({
  status: z.enum(['running', 'paused', 'completed', 'cancelled']).optional(),
  elapsedSeconds: z.number().int().min(0).optional(),
  endedAt: z.string().datetime().optional().nullable(),
});

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  type: z.enum(['income', 'expense']),
});
export const categoryUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  archived: z.boolean().optional(),
  expectedVersion: z.number().int().positive().optional(),
});

export const transactionCreateSchema = z.object({
  id: uuid.optional(),
  type: z.enum(['income', 'expense']),
  amount: positiveMoney,
  categoryId: uuid,
  occurredAt: z.string().datetime().optional(),
  occurredOn: dateOnly.optional(),
  note: z.string().max(500).optional().nullable(),
  paymentMethod: z.enum(['cash', 'upi', 'card', 'bank', 'wallet', 'other']).optional().nullable(),
});
export const transactionUpdateSchema = z.object({
  type: z.enum(['income', 'expense']).optional(),
  amount: positiveMoney.optional(),
  categoryId: uuid.optional(),
  occurredAt: z.string().datetime().optional(),
  occurredOn: dateOnly.optional(),
  note: z.string().max(500).optional().nullable(),
  paymentMethod: z.enum(['cash', 'upi', 'card', 'bank', 'wallet', 'other']).optional().nullable(),
  expectedVersion: z.number().int().positive(),
});

export const budgetUpsertSchema = z.object({
  categoryId: uuid,
  month: monthKey,
  limitAmount: money.refine((n) => n >= 0, 'Limit cannot be negative'),
  expectedVersion: z.number().int().positive().optional(),
});
export const budgetUpdateSchema = z.object({
  limitAmount: money.refine((n) => n >= 0, 'Limit cannot be negative'),
  expectedVersion: z.number().int().positive(),
});

export const savingsGoalCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  targetAmount: positiveMoney,
  deadline: dateOnly.optional().nullable(),
  status: z.enum(['active', 'completed', 'archived']).default('active'),
});
export const savingsGoalUpdateSchema = savingsGoalCreateSchema.partial().extend({ expectedVersion: z.number().int().positive() });
export const savingsContributionSchema = z.object({
  amount: money.refine((n) => n !== 0, 'Contribution cannot be zero'),
  occurredOn: dateOnly.optional(),
  note: z.string().max(300).optional().nullable(),
  reversesContributionId: uuid.optional().nullable(),
});

export const subscriptionCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  amount: positiveMoney,
  cycle: z.enum(['weekly', 'monthly', 'quarterly', 'half_yearly', 'yearly']).default('monthly'),
  nextRenewal: dateOnly,
  enabled: z.boolean().default(true),
  reminderDaysBefore: z.number().int().min(0).max(30).default(1),
});
export const subscriptionUpdateSchema = subscriptionCreateSchema.partial().extend({ expectedVersion: z.number().int().positive(), archived: z.boolean().optional() });

export const habitCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  unit: z.string().trim().min(1).max(30).default('times'),
  target: z.number().positive().default(1),
  schedule: recurrenceSchema.default({ frequency: 'daily', interval: 1 }),
  reminderTime: z.string().regex(/^\d{2}:\d{2}$/).optional().nullable(),
});
export const habitUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  unit: z.string().trim().min(1).max(30).optional(),
  target: z.number().positive().optional(),
  schedule: recurrenceSchema.optional(),
  effectiveFrom: dateOnly.optional(),
  reminderTime: z.string().regex(/^\d{2}:\d{2}$/).optional().nullable(),
  archived: z.boolean().optional(),
  expectedVersion: z.number().int().positive(),
});
export const habitLogSchema = z.object({
  value: z.number().min(0),
  note: z.string().max(300).optional().nullable(),
});

export const goalCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(4000).optional().nullable(),
  target: z.number().positive(),
  unit: z.string().trim().min(1).max(30).default('units'),
  deadline: dateOnly.optional().nullable(),
  status: z.enum(['active', 'completed', 'archived']).default('active'),
});
export const goalUpdateSchema = goalCreateSchema.partial().extend({ expectedVersion: z.number().int().positive() });
export const goalLogCreateSchema = z.object({
  delta: z.number()
    .finite('Delta must be a finite number')
    .refine((n) => n !== 0, 'Delta cannot be zero')
    .refine((n) => Math.abs(n) <= 1_000_000_000, 'Delta is too large')
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'Delta supports at most 2 decimal places'),
  occurredOn: dateOnly.optional(),
  note: z.string().max(300).optional().nullable(),
});
export const milestoneCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  dueDate: dateOnly.optional().nullable(),
  position: z.number().int().min(0).default(0),
});
export const milestoneUpdateSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  dueDate: dateOnly.optional().nullable(),
  status: z.enum(['pending', 'completed']).optional(),
  position: z.number().int().min(0).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

export const skillCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  level: z.number().int().min(1).max(5).default(1),
  target: z.number().int().min(1).max(5).default(5),
});
export const skillUpdateSchema = skillCreateSchema.partial().extend({ archived: z.boolean().optional(), expectedVersion: z.number().int().positive().optional() });
export const roadmapItemCreateSchema = z.object({
  skillId: uuid.optional().nullable(),
  title: z.string().trim().min(1).max(160),
  description: z.string().max(2000).optional().nullable(),
  resourceUrl: z.string().url().max(2000).refine((u) => /^https?:\/\//.test(u), 'Only http/https URLs are allowed').optional().nullable(),
  status: z.enum(['pending', 'in_progress', 'completed']).default('pending'),
});
export const roadmapItemUpdateSchema = roadmapItemCreateSchema.partial().extend({
  position: z.number().int().min(0).optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export const learningLogCreateSchema = z.object({
  skillId: uuid.optional().nullable(),
  roadmapItemId: uuid.optional().nullable(),
  minutes: z.number().int().positive('Minutes must be positive'),
  occurredOn: dateOnly.optional(),
  notes: z.string().max(2000).optional().nullable(),
});
export const learningLogUpdateSchema = learningLogCreateSchema.partial().extend({ expectedVersion: z.number().int().positive() });

export const noteCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().max(100000).optional(),
  tags: z.array(z.string().trim().min(1).max(30)).max(20).optional(),
  pinned: z.boolean().optional(),
});
export const noteUpdateSchema = noteCreateSchema.partial().extend({ expectedVersion: z.number().int().positive() });
export const bookmarkCreateSchema = z.object({
  url: z.string().url().max(2000).refine((u) => /^https?:\/\//i.test(u), 'Only http/https URLs are allowed'),
  title: z.string().trim().min(1).max(200),
  tags: z.array(z.string().trim().min(1).max(30)).max(20).optional(),
});
export const bookmarkUpdateSchema = bookmarkCreateSchema.partial().extend({ expectedVersion: z.number().int().positive() });
export const snippetCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  language: z.string().trim().min(1).max(40).optional(),
  code: z.string().max(50000),
  tags: z.array(z.string().trim().min(1).max(30)).max(20).optional(),
});
export const snippetUpdateSchema = snippetCreateSchema.partial().extend({ expectedVersion: z.number().int().positive() });

const timezoneName = z.string().min(1).max(60).refine((tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'Invalid timezone');

export const reminderCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  scheduledAt: z.string().datetime(),
  timezone: timezoneName.default('Asia/Kolkata'),
  recurrence: recurrenceSchema.nullable().optional(),
  enabled: z.boolean().default(true),
  targetType: z.enum(['task', 'goal', 'habit', 'document', 'subscription']).optional().nullable(),
  targetId: uuid.optional().nullable(),
});
export const reminderUpdateSchema = reminderCreateSchema.partial().extend({ expectedVersion: z.number().int().positive().optional() });

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  avatarKey: z.string().max(60).optional().nullable(),
  timezone: z.string().min(1).max(60).optional(),
  currency: z.literal('INR').optional(),
  acceptedLegal: z.array(z.object({ documentKey: z.enum(['terms', 'privacy']), version: z.string() })).optional(),
});
export const preferencesUpdateSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  quietHours: z.object({ enabled: z.boolean(), start: z.string(), end: z.string() }).nullable().optional(),
  notificationPrefs: z.record(z.string(), z.boolean()).optional(),
  locale: z.enum(['en-IN', 'ta-IN', 'te-IN', 'hi-IN']).optional(),
  voiceEnabled: z.boolean().optional(),
  readAloud: z.boolean().optional(),
  speechRate: z.number().min(0.5).max(2).optional(),
  simplifiedMode: z.boolean().optional(),
  textScale: z.number().min(0.85).max(1.6).optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export const onboardingSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  timezone: z.string().min(1).default('Asia/Kolkata'),
  currency: z.literal('INR').default('INR'),
  focusAreas: z.array(z.string()).default([]),
});

export const feedbackSchema = z.object({
  category: z.enum(['bug', 'feature', 'content', 'account', 'other']),
  message: z.string().trim().min(5).max(5000),
  contactEmail: z.string().email().max(200).optional().nullable(),
  attachmentKey: z.string().max(300).optional().nullable(),
});
export const exportCreateSchema = z.object({
  type: z.enum(['full', 'finance_csv', 'transactions_csv']).default('full'),
  filters: z.record(z.string(), z.unknown()).optional(),
});

export const aiPreferencesSchema = z.object({
  consent: z.boolean().optional(),
  scopes: z.array(z.enum(['tasks', 'habits', 'finance', 'goals', 'learning', 'notes', 'reminders'])).optional(),
  historyRetentionDays: z.union([z.literal(7), z.literal(30), z.literal(90)]).optional(),
});
export const aiMessageSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  scopes: z.array(z.enum(['tasks', 'habits', 'finance', 'goals', 'learning', 'notes', 'reminders'])).optional(),
});
export const aiActionConfirmSchema = z.object({ expectedVersion: z.number().int().positive().optional() });

export const referralRedeemSchema = z.object({ code: z.string().trim().min(4).max(20) });
export const friendRequestCreateSchema = z.object({ code: z.string().trim().min(4).max(20) });
export const friendRequestUpdateSchema = z.object({ action: z.enum(['accept', 'reject', 'cancel']) });
export const blockCreateSchema = z.object({ userId: uuid });
export const spaceCreateSchema = z.object({ friendId: uuid.optional(), title: z.string().trim().min(1).max(80).optional() });
export const spaceUpdateSchema = z.object({ title: z.string().trim().min(1).max(80).optional(), expectedVersion: z.number().int().positive().optional() });
export const spacePreferencesSchema = z.object({
  taskEditPolicy: z.enum(['assignee_or_creator', 'both']).optional(),
  shareActivity: z.boolean().optional(),
  muted: z.boolean().optional(),
});
export const sharedGoalCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  target: z.number().positive(),
  unit: z.string().trim().min(1).max(30).default('units'),
  dueAt: z.string().datetime().optional().nullable(),
});
export const sharedGoalUpdateSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  target: z.number().positive().optional(),
  unit: z.string().trim().min(1).max(30).optional(),
  dueAt: z.string().datetime().optional().nullable(),
  action: z.enum(['agree', 'reject', 'archive', 'complete', 'reopen']).optional(),
  expectedVersion: z.number().int().positive(),
});
export const sharedGoalContributionSchema = z.object({
  amount: z.number().refine((n) => n !== 0),
  note: z.string().max(300).optional().nullable(),
});
export const sharedTaskCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  assigneeId: uuid.optional().nullable(),
  dueAt: z.string().datetime().optional().nullable(),
});
export const sharedTaskUpdateSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  assigneeId: uuid.optional().nullable(),
  dueAt: z.string().datetime().optional().nullable(),
  status: z.enum(['open', 'completed', 'archived']).optional(),
  action: z.enum(['accept_assignment', 'decline_assignment', 'reopen']).optional(),
  expectedVersion: z.number().int().positive(),
});
export const sharedHabitCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  schedule: recurrenceSchema.default({ frequency: 'daily', interval: 1 }),
  timezone: z.string().min(1).default('Asia/Kolkata'),
});
export const sharedHabitUpdateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  schedule: recurrenceSchema.optional(),
  optIn: z.boolean().optional(),
  archived: z.boolean().optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export const sharedHabitCheckinSchema = z.object({ completed: z.boolean().default(true) });
export const sharedReminderCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  scheduledAt: z.string().datetime(),
  timezone: timezoneName.default('Asia/Kolkata'),
  recurrence: recurrenceSchema.nullable().optional(),
});
export const sharedReminderUpdateSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  scheduledAt: z.string().datetime().optional(),
  timezone: timezoneName.optional(),
  recurrence: recurrenceSchema.nullable().optional(),
  action: z.enum(['accept', 'decline', 'cancel']).optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export const reactionCreateSchema = z.object({ type: z.enum(['heart', 'clap', 'star', 'rocket', 'fire']) });
export const reportCreateSchema = z.object({
  subjectId: uuid,
  reason: z.enum(['harassment', 'spam', 'inappropriate', 'impersonation', 'other']),
  details: z.string().trim().min(5).max(2000),
  resourceType: z.string().max(40).optional().nullable(),
  resourceId: uuid.optional().nullable(),
});
export const voiceInterpretSchema = z.object({
  transcript: z.string().min(1).max(1000),
  locale: z.enum(['en-IN', 'ta-IN', 'te-IN', 'hi-IN']).default('en-IN'),
  context: z.record(z.string(), z.unknown()).optional(),
});
