import { prisma } from '../lib/prisma';

const PRIVACY_VERSION = '1.0';
const TERMS_VERSION = '1.0';

const privacyBody = `# LifePilot Privacy Policy (Version 1.0)

Effective date: 17 December 2026

LifePilot is a private, personal life-management app. Your tasks, finances, habits, notes, documents and AI conversations belong to you.

## What we collect
- Account details: your name, email address and sign-in provider.
- Content you create: tasks, transactions, budgets, habits, goals, notes, reminders, vault documents and shared workspace items.
- Preferences: timezone, theme, notification settings, language and accessibility settings.
- Optional AI data: only the modules you explicitly allow, and never your vault.

## How we use it
We use your data only to provide and secure LifePilot. We do not sell data, show advertising or run a public social network. We do not provide medical or financial advice.

## Storage and retention
Data is stored in PostgreSQL and private object storage with encryption in transit. Documents are scanned before download. Account deletion removes access immediately and queues a purge within 30 days; encrypted backups expire within 90 days.

## Your choices
You can export your data, revoke AI consent, leave shared workspaces, block other users and delete your account from Settings.

## Contact
For privacy questions, use the Help centre or email support@lifepilot.app.`;

const termsBody = `# LifePilot Terms and Conditions (Version 1.0)

Effective date: 17 December 2026

By using LifePilot you agree to use the app lawfully and only with data you have the right to store.

## Your account
You are responsible for keeping your sign-in credentials secure. Biometric lock protects local access but does not replace server authentication.

## Shared spaces
Together spaces are private to invited, accepted friends. Harassment, spam, impersonation and inappropriate content are not allowed. You can block or report users at any time; we may suspend accounts that abuse the service.

## Subscriptions and finances
LifePilot records manual entries and does not link to bank accounts, initiate payments, or provide financial advice. Subscription renewal reminders do not create transactions automatically.

## AI assistant
AI is opt-in, scoped to modules you select, and never reads your vault. AI responses may be inaccurate and write actions require your confirmation. Do not rely on AI for medical, legal or financial advice.

## Termination
You may delete your account in Settings. We may suspend accounts that violate these terms or put the service or other users at risk.

## Contact
Questions about these terms can be sent through the Help centre or support@lifepilot.app.`;

const helpArticles = [
  {
    slug: 'getting-started',
    title: 'Getting started with LifePilot',
    keywords: ['start', 'home', 'quick add', 'tabs'],
    body: 'Use the five tabs — Home, Tasks, Money, Habits and More — to move around the app. Home shows your daily mission, priorities, spending and habits. Tap Quick add to create a task, expense, income, habit or reminder in seconds.',
  },
  {
    slug: 'tasks-and-recurring-tasks',
    title: 'Tasks, reminders and recurrence',
    keywords: ['tasks', 'recurring', 'repeat', 'priority', 'reminder'],
    body: 'Create a task from Tasks or Quick add. Add a due date or time, priority and an optional repeat schedule. Recurring tasks create one occurrence per scheduled date. Reminders can be linked to a task, goal, habit, document or subscription.',
  },
  {
    slug: 'money-budgets-and-savings',
    title: 'How balances and budgets work',
    keywords: ['money', 'balance', 'budget', 'savings', 'csv', 'INR'],
    body: 'All amounts are in Indian Rupees (INR). Balance is income minus expenses for the selected month. Budgets track expenses per category and month. Savings contributions are held separately and never count as expenses. Export a CSV report from Financial reports; totals always match the displayed figures.',
  },
  {
    slug: 'habits-and-streaks',
    title: 'Habits, schedules and streaks',
    keywords: ['habit', 'streak', 'calendar', 'schedule'],
    body: 'Each habit has a schedule, target and unit. Complete it by logging a value that meets or exceeds the target on a scheduled day. A streak counts consecutive scheduled completions and ignores unscheduled days. Editing a schedule changes only future days; past completions stay intact.',
  },
  {
    slug: 'digital-vault',
    title: 'Using the digital vault safely',
    keywords: ['vault', 'documents', 'upload', 'biometric', 'scan'],
    body: 'The vault accepts PDF, JPEG and PNG files up to 10 MB. Files upload privately, are scanned, and can only be downloaded through a short-lived signed link after the scan is clean. Open the vault with biometrics or your device lock. Vault files are never available to the AI assistant.',
  },
  {
    slug: 'ai-assistant-privacy',
    title: 'AI assistant privacy and confirmation',
    keywords: ['ai', 'assistant', 'consent', 'privacy', 'scopes'],
    body: 'AI is off until you consent and choose which modules it may read. Vault data is always excluded. Proposed write actions such as creating a task or logging an expense are shown for confirmation and never run without your approval.',
  },
  {
    slug: 'together-sharing',
    title: 'Together: friends and shared spaces',
    keywords: ['together', 'friends', 'shared', 'referral', 'block', 'report'],
    body: 'Share your personal code or redeem a friend’s code from Together. Only accepted friends can create a two-person space. Shared goals, tasks, habits and reminders are visible only to active members. You can mute, leave, block or report at any time; leaving revokes access immediately.',
  },
  {
    slug: 'export-and-delete-account',
    title: 'Exporting data and deleting your account',
    keywords: ['export', 'backup', 'delete', 'account', 'privacy'],
    body: 'Request an export from Settings → Data backup and export. You will be asked to confirm your identity; the export contains only records you own and expires after 7 days. Deleting your account immediately blocks access and queues a purge within 30 days. Shared content follows the Together retention rules.',
  },
  {
    slug: 'voice-and-accessibility',
    title: 'Voice commands and accessibility',
    keywords: ['voice', 'speak', 'accessibility', 'talkback', 'large text', 'language'],
    body: 'Open Voice setup to choose English, Tamil, Telugu or Hindi and test your microphone. Every editable non-secret text field has a microphone button. Voice commands preview what will happen and wait for confirmation before saving. Accessibility preferences let you enable read-aloud, simpler layouts, larger text and slower speech.',
  },
];

const badges = [
  { key: 'first-task', name: 'First Step', description: 'Completed your first task.', criteria: { event: 'task_completed', threshold: 1 }, icon: 'checkmark-done-outline', accent: 'green' },
  { key: 'task-ten', name: 'Task Tamer', description: 'Completed 10 tasks.', criteria: { event: 'task_completed', threshold: 10 }, icon: 'list-outline', accent: 'blue' },
  { key: 'first-expense', name: 'Money Minder', description: 'Recorded your first transaction.', criteria: { event: 'transaction_created', threshold: 1 }, icon: 'wallet-outline', accent: 'yellow' },
  { key: 'first-budget', name: 'Budget Builder', description: 'Created your first monthly budget.', criteria: { event: 'budget_created', threshold: 1 }, icon: 'pie-chart-outline', accent: 'cyan' },
  { key: 'first-habit', name: 'Habit Starter', description: 'Created your first habit.', criteria: { event: 'habit_created', threshold: 1 }, icon: 'repeat-outline', accent: 'coral' },
  { key: 'habit-streak-7', name: 'Seven Streak', description: 'Reached a 7-day habit streak.', criteria: { event: 'habit_streak', threshold: 7 }, icon: 'flame-outline', accent: 'coral' },
  { key: 'first-goal', name: 'Goal Setter', description: 'Created your first goal.', criteria: { event: 'goal_created', threshold: 1 }, icon: 'flag-outline', accent: 'green' },
  { key: 'first-focus', name: 'Deep Work', description: 'Finished your first focus session.', criteria: { event: 'focus_completed', threshold: 1 }, icon: 'timer-outline', accent: 'blue' },
  { key: 'first-note', name: 'Note Taker', description: 'Wrote your first note.', criteria: { event: 'note_created', threshold: 1 }, icon: 'book-outline', accent: 'yellow' },
  { key: 'first-learning', name: 'Curious Mind', description: 'Logged your first learning activity.', criteria: { event: 'learning_logged', threshold: 1 }, icon: 'school-outline', accent: 'cyan' },
  { key: 'first-friend', name: 'Better Together', description: 'Connected with your first friend.', criteria: { event: 'friend_accepted', threshold: 1 }, icon: 'people-outline', accent: 'green' },
  { key: 'first-ai-chat', name: 'AI Explorer', description: 'Started your first AI conversation.', criteria: { event: 'ai_message_sent', threshold: 1 }, icon: 'sparkles-outline', accent: 'coral' },
];

let cached = false;

export async function ensureStaticContent(force = false) {
  if (cached && !force) return;
  for (const [key, title, body, version] of [
    ['privacy', 'Privacy Policy', privacyBody, PRIVACY_VERSION],
    ['terms', 'Terms and Conditions', termsBody, TERMS_VERSION],
  ] as const) {
    await prisma.legalDocument.upsert({
      where: { documentKey_version: { documentKey: key, version } },
      create: { documentKey: key, version, title, body, effectiveDate: new Date('2026-12-17T00:00:00.000Z'), active: true },
      update: { title, body, active: true },
    });
  }
  for (const article of helpArticles) {
    await prisma.helpArticle.upsert({
      where: { slug: article.slug },
      create: article,
      update: { title: article.title, body: article.body, keywords: article.keywords, active: true },
    });
  }
  for (const badge of badges) {
    await prisma.badge.upsert({
      where: { key: badge.key },
      create: { ...badge, criteriaVersion: 1 },
      update: { name: badge.name, description: badge.description, criteria: badge.criteria, icon: badge.icon, accent: badge.accent, active: true },
    });
  }
  cached = true;
}

export async function currentLegalVersions() {
  const docs = await prisma.legalDocument.findMany({ where: { active: true }, orderBy: { publishedAt: 'desc' } });
  const map: Record<string, { version: string; effectiveDate: string; title: string }> = {};
  for (const doc of docs) {
    if (!map[doc.documentKey]) {
      map[doc.documentKey] = { version: doc.version, effectiveDate: doc.effectiveDate.toISOString().slice(0, 10), title: doc.title };
    }
  }
  return map;
}
