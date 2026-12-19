import { mkdir, rm } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { prisma } from '../lib/prisma';
import { ensureStaticContent } from '../services/staticContent';

const USER_TABLES = [
  'profiles',
  'preferences',
  'push_tokens',
  'legal_acceptances',
  'tasks',
  'subtasks',
  'focus_sessions',
  'categories',
  'transactions',
  'budgets',
  'savings_goals',
  'savings_contributions',
  'subscriptions',
  'habits',
  'habit_schedule_versions',
  'habit_logs',
  'goals',
  'milestones',
  'goal_logs',
  'skills',
  'roadmap_items',
  'learning_logs',
  'notes',
  'bookmarks',
  'snippets',
  'document_categories',
  'documents',
  'ai_preferences',
  'ai_conversations',
  'ai_messages',
  'ai_actions',
  'achievements',
  'reminders',
  'notifications',
  'jobs',
  'exports',
  'feedback',
  'mutation_keys',
  'referral_codes',
  'referrals',
  'friend_requests',
  'friendships',
  'blocks',
  'spaces',
  'space_members',
  'shared_goals',
  'goal_contributions',
  'shared_tasks',
  'shared_habits',
  'shared_habit_members',
  'shared_habit_logs',
  'shared_reminders',
  'reminder_recipients',
  'shared_activity',
  'reactions',
  'reports',
];

export async function resetData() {
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${USER_TABLES.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

export async function login(app: Express, name = 'Test Pilot'): Promise<{ token: string; userId: string; agent: ReturnType<typeof request.agent>; auth: string }> {
  const response = await request(app).post('/v1/auth/dev-login').send({ name });
  if (response.status !== 200) throw new Error(`dev-login failed: ${response.status} ${JSON.stringify(response.body)}`);
  const token = response.body.data.token as string;
  return { token, userId: response.body.data.userId as string, agent: request.agent(app), auth: `Bearer ${token}` };
}

beforeAll(async () => {
  await mkdir(process.env.STORAGE_DIR!, { recursive: true });
  await resetData();
  await ensureStaticContent();
});

beforeEach(async () => {
  await resetData();
});

afterAll(async () => {
  await rm(process.env.STORAGE_DIR!, { recursive: true, force: true }).catch(() => undefined);
  await prisma.$disconnect();
});
