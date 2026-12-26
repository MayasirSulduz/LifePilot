import { Router } from 'express';
import { addDays, todayInTimezone, voiceInterpretSchema } from '@lifepilot/shared';
import { prisma } from '../lib/prisma';
import { asyncHandler, dataResponse, validate } from '../lib/http';
import { requireAuth } from '../lib/auth';
import { zonedDateTimeToUtc } from '../lib/time';

export const voiceRouter = Router();
voiceRouter.use(requireAuth);

type Intent = 'create_task' | 'complete_task' | 'create_expense' | 'log_habit' | 'update_goal' | 'create_reminder' | 'navigate' | 'unknown';

const LOCAL_PROMPTS: Record<string, Partial<Record<Intent, string>>> = {
  'en-IN': {
    create_task: 'Shall I add this task?',
    complete_task: 'Shall I mark this task complete?',
    create_expense: 'Shall I save this expense?',
    log_habit: 'Shall I log this habit?',
    update_goal: 'Shall I add progress to this goal?',
    create_reminder: 'Shall I set this reminder?',
    navigate: 'Shall I open this screen?',
    unknown: "I couldn't understand that command. Please try again.",
  },
  'hi-IN': {
    create_task: 'क्या मैं यह कार्य जोड़ दूँ?',
    complete_task: 'क्या मैं इस कार्य को पूरा हुआ चिह्नित करूँ?',
    create_expense: 'क्या मैं यह खर्च सहेजूँ?',
    log_habit: 'क्या मैं इस आदत को दर्ज करूँ?',
    update_goal: 'क्या मैं इस लक्ष्य में प्रगति जोड़ूँ?',
    create_reminder: 'क्या मैं यह रिमाइंडर सेट करूँ?',
    navigate: 'क्या मैं यह स्क्रीन खोलूँ?',
    unknown: 'मैं यह कमांड नहीं समझ पाया। कृपया फिर से बोलें।',
  },
  'ta-IN': {
    create_task: 'இந்த பணியைச் சேர்க்கவா?',
    complete_task: 'இந்த பணியை முடிந்ததாகக் குறிக்கவா?',
    create_expense: 'இந்த செலவைச் சேமிக்கவா?',
    log_habit: 'இந்த பழக்கத்தைப் பதிவு செய்யவா?',
    update_goal: 'இந்த இலக்கில் முன்னேற்றத்தைச் சேர்க்கவா?',
    create_reminder: 'இந்த நினைவூட்டலை அமைக்கவா?',
    navigate: 'இந்த திரையைத் திறக்கவா?',
    unknown: 'இந்த கட்டளையைப் புரிந்துகொள்ள முடியவில்லை. மீண்டும் சொல்லுங்கள்.',
  },
  'te-IN': {
    create_task: 'ఈ పనిని జోడించాలా?',
    complete_task: 'ఈ పనిని పూర్తయినట్లు గుర్తించాలా?',
    create_expense: 'ఈ ఖర్చును సేవ్ చేయాలా?',
    log_habit: 'ఈ అలవాటును నమోదు చేయాలా?',
    update_goal: 'ఈ లక్ష్యంలో పురోగతిని జోడించాలా?',
    create_reminder: 'ఈ రిమైండర్‌ను సెట్ చేయాలా?',
    navigate: 'ఈ స్క్రీన్‌ను తెరవాలా?',
    unknown: 'ఈ ఆదేశం అర్థం కాలేదు. దయచేసి మళ్లీ చెప్పండి.',
  },
};

function parseDayWord(text: string, today: string): { date: string; rest: string } {
  const lower = text.toLowerCase();
  if (/\btomorrow\b|\bkal\b/.test(lower)) return { date: addDays(today, 1), rest: text.replace(/\b(tomorrow|kal)\b/gi, '').trim() };
  if (/\btoday\b|\baaj\b/.test(lower)) return { date: today, rest: text.replace(/\b(today|aaj)\b/gi, '').trim() };
  const iso = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso?.[1]) return { date: iso[1], rest: text.replace(iso[0], '').trim() };
  return { date: today, rest: text };
}

function parseTime(text: string): { time: string | null; rest: string } {
  const match = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (match) {
    let hour = Number(match[1]);
    const minute = match[2] ? Number(match[2]) : 0;
    const suffix = match[3]!.toLowerCase();
    if (suffix === 'pm' && hour < 12) hour += 12;
    if (suffix === 'am' && hour === 12) hour = 0;
    if (hour > 23 || minute > 59) return { time: null, rest: text };
    return { time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, rest: text.replace(match[0], '').trim() };
  }
  const h24 = text.match(/\b(?:at\s+)(\d{1,2}):(\d{2})\b/);
  if (h24 && Number(h24[1]) <= 23 && Number(h24[2]) <= 59) {
    return { time: `${String(Number(h24[1])).padStart(2, '0')}:${h24[2]}`, rest: text.replace(h24[0], '').trim() };
  }
  return { time: null, rest: text };
}

function cleanTitle(value: string): string {
  return value
    .replace(/\b(?:for|by)\s+(?:today|tomorrow|kal|aaj)\b/gi, '')
    .replace(/\b(?:today|tomorrow|aaj|kal)\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '')
    .slice(0, 200);
}

function matchByTitle<T extends { title?: string | null; name?: string | null }>(items: T[], needle: string): T | undefined {
  const q = needle.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return undefined;
  const qTokens = q.split(' ').filter((t) => t.length > 1);
  let best: { item: T; score: number } | undefined;
  for (const item of items) {
    const label = String(item.title ?? item.name ?? '').toLowerCase();
    let score = 0;
    if (label.includes(q) || q.includes(label)) score = 100 + Math.min(label.length, q.length);
    else {
      const tokens = label.split(/\s+/);
      score = qTokens.filter((t) => tokens.some((tok) => tok.includes(t) || t.includes(tok))).length * 10;
    }
    if (score > 0 && (!best || score > best.score)) best = { item, score };
  }
  return best?.item;
}

const NAV_ROUTES: Array<{ words: RegExp; route: string; title: string }> = [
  { words: /\b(?:home|dashboard|today)\b/, route: '/home', title: 'Home' },
  { words: /\btasks?\b|\bkaam\b/, route: '/tasks', title: 'Tasks' },
  { words: /\b(?:habits?|streaks?)\b/, route: '/habits', title: 'Habits' },
  { words: /\b(?:finance|money|budget|expenses?|kharch)\b/, route: '/finance', title: 'Finance' },
  { words: /\bgoals?\b/, route: '/goals', title: 'Goals' },
  { words: /\b(?:learn|learning|skills?)\b/, route: '/learning', title: 'Learning' },
  { words: /\b(?:notes?|second brain|bookmarks?)\b/, route: '/notes', title: 'Second Brain' },
  { words: /\b(?:vault|documents?)\b/, route: '/vault', title: 'Digital Vault' },
  { words: /\b(?:settings?|preferences?)\b/, route: '/settings', title: 'Settings' },
  { words: /\b(?:together|friends?|shared)\b/, route: '/together', title: 'Together' },
];

voiceRouter.post(
  '/voice/interpret',
  asyncHandler(async (req, res) => {
    const body = validate(voiceInterpretSchema, req.body);
    const userId = req.user!.userId;
    const transcript = body.transcript.trim();
    const lower = transcript.toLowerCase();
    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId } });
    const timezone = profile.timezone;
    const today = todayInTimezone(timezone);

    const empty = {
      transcript,
      locale: body.locale,
      intent: 'unknown' as Intent,
      confidence: 0,
      fields: {} as Record<string, unknown>,
      matches: [] as Array<{ id: string; label: string }>,
      requiresConfirmation: true,
      destructive: false,
      prompt: 'I could not understand that command. Try “add task Call the bank tomorrow” or “spent 250 on lunch”.',
      promptLocalized: LOCAL_PROMPTS[body.locale]?.unknown ?? null,
      alternatives: [] as string[],
      note: 'Preview only. Nothing was saved. Confirm in the app to apply this command.',
    };

    const localized = (intent: Intent, prompt: string, promptLocalized: string | null) => promptLocalized ?? LOCAL_PROMPTS[body.locale]?.[intent] ?? null;
    const finish = (result: Partial<typeof empty> & { intent: Intent; confidence: number; prompt: string; fields: Record<string, unknown>; matches?: Array<{ id: string; label: string }> }) => {
      const payload = {
        ...empty,
        ...result,
        promptLocalized: localized(result.intent, result.prompt, null),
      };
      return dataResponse(res, payload);
    };

    // 1. Navigation commands
    if (/^(?:open|go to|show|navigate to|kholo)\b/i.test(transcript) || /\b(?:screen|page)\b/.test(lower)) {
      const nav = NAV_ROUTES.find((n) => n.words.test(lower));
      if (nav) {
        return finish({
          intent: 'navigate',
          confidence: 0.9,
          fields: { route: nav.route },
          matches: [],
          prompt: `Open ${nav.title}?`,
        });
      }
    }

    // 2. Reminders: "remind me to ..."
    const remindMatch = transcript.match(/\b(?:remind me|reminder|yaad dilana)\b(?:\s+to)?\s+(.+)/i);
    if (remindMatch?.[1]) {
      const timeParsed = parseTime(remindMatch[1]);
      const dayParsed = parseDayWord(timeParsed.rest, today);
      const title = cleanTitle(dayParsed.rest.replace(/\b(?:to|for)\b\s*$/i, ''));
      const hasExplicitDay = /\b(tomorrow|today|kal|aaj)\b/i.test(remindMatch[1]) || /\b20\d{2}-\d{2}-\d{2}\b/.test(remindMatch[1]);
      const time = timeParsed.time ?? (hasExplicitDay ? '09:00' : null);
      if (!title) return finish({ intent: 'unknown', confidence: 0.4, fields: {}, prompt: 'What should I remind you about and when?' });
      if (!time) {
        return finish({
          intent: 'create_reminder',
          confidence: 0.65,
          fields: { title, timezone, needsTime: true },
          prompt: `Remind you to “${title}”. What time should I set?`,
        });
      }
      const date = hasExplicitDay ? dayParsed.date : /^\d{4}-\d{2}-\d{2}$/.test(dayParsed.date) && /\b20\d{2}-\d{2}-\d{2}\b/.test(remindMatch[1]) ? dayParsed.date : today;
      const scheduledAt = zonedDateTimeToUtc(date, time, timezone);
      if (scheduledAt.getTime() < Date.now() - 60000 && !hasExplicitDay) {
        // If the time already passed today, suggest tomorrow at that time.
        const tomorrow = zonedDateTimeToUtc(addDays(today, 1), time, timezone);
        return finish({
          intent: 'create_reminder',
          confidence: 0.8,
          fields: { title, timezone, date: addDays(today, 1), time, scheduledAt: tomorrow.toISOString() },
          prompt: `${time} has already passed today. Set “${title}” for tomorrow at ${time}?`,
        });
      }
      return finish({
        intent: 'create_reminder',
        confidence: 0.9,
        fields: { title, timezone, date: hasExplicitDay ? dayParsed.date : today, time, scheduledAt: scheduledAt.toISOString() },
        prompt: `Set reminder “${title}” for ${date} at ${time}?`,
      });
    }

    // 3. Expenses / income
    const expenseMatch = transcript.match(/\b(?:spent|paid|expense(?:d)?|kharch(?:\s+kiya)?|selavu)\s*(?:₹|rs\.?|rupees?|inr)?\s*([\d,]+(?:\.\d+)?)\s*(?:on|for|ku|ke liye)?\s*(.*)/i);
    if (expenseMatch?.[1]) {
      const amount = Number(expenseMatch[1].replace(/,/g, ''));
      if (Number.isFinite(amount) && amount > 0) {
        const qualifier = (expenseMatch[2] ?? '').replace(/\b(?:today|aaj)\b/gi, '').trim();
        const categories = await prisma.category.findMany({ where: { userId, type: 'expense', archivedAt: null } });
        const category = (qualifier ? matchByTitle(categories, qualifier) : undefined) ?? categories.find((c) => c.normalizedName === 'other') ?? categories[0];
        const ambiguous = qualifier.length > 0 && !matchByTitle(categories, qualifier);
        return finish({
          intent: 'create_expense',
          confidence: ambiguous ? 0.7 : 0.92,
          fields: { type: 'expense', amount, categoryId: category?.id ?? null, categoryName: category?.name ?? 'Other', note: qualifier || category?.name || 'Expense', occurredOn: today },
          matches: category ? [{ id: category.id, label: category.name }] : [],
          prompt: `Save an expense of ₹${amount.toFixed(2)} under ${category?.name ?? 'Other'}?${ambiguous ? ' I guessed the category — you can change it.' : ''}`,
        });
      }
    }
    const incomeMatch = transcript.match(/\b(?:received|got|income|earned)\s*(?:₹|rs\.?|rupees?|inr)?\s*([\d,]+(?:\.\d+)?)\s*(?:from|as|for)?\s*(.*)/i);
    if (incomeMatch?.[1]) {
      const amount = Number(incomeMatch[1].replace(/,/g, ''));
      if (Number.isFinite(amount) && amount > 0) {
        const qualifier = (incomeMatch[2] ?? '').trim();
        const categories = await prisma.category.findMany({ where: { userId, type: 'income', archivedAt: null } });
        const category = (qualifier ? matchByTitle(categories, qualifier) : undefined) ?? categories.find((c) => c.normalizedName === 'other income') ?? categories[0];
        return finish({
          intent: 'create_expense',
          confidence: 0.88,
          fields: { type: 'income', amount, categoryId: category?.id ?? null, categoryName: category?.name ?? 'Other Income', note: qualifier || category?.name || 'Income', occurredOn: today },
          matches: category ? [{ id: category.id, label: category.name }] : [],
          prompt: `Save income of ₹${amount.toFixed(2)} under ${category?.name ?? 'Other Income'}?`,
        });
      }
    }

    // 4. Complete a task
    if (/\b(?:completed?|finish(?:ed)?|mark(?:ed)?|done|close[d]?|khatam)\b/i.test(transcript)) {
      const targetPart = transcript.replace(/^.*?\b(?:completed?|finish(?:ed)?|mark(?:ed)?|done|close[d]?|khatam)\b(?:\s+(?:task|the task|my task|kaam))?\s*/i, '').replace(/\b(?:as\s+)?(?:done|complete|completed|finished)\b/gi, '').trim();
      const tasks = await prisma.task.findMany({ where: { userId, deletedAt: null, status: 'open' }, orderBy: { createdAt: 'desc' } });
      const matched = matchByTitle(tasks, targetPart) ?? (targetPart.length === 0 && /\btasks?\b|\bkaam\b/i.test(transcript) && tasks.length === 1 ? tasks[0] : undefined);
      if (matched) {
        return finish({
          intent: 'complete_task',
          confidence: 0.86,
          fields: { taskId: matched.id, title: matched.title },
          matches: [{ id: matched.id, label: matched.title }],
          prompt: `Mark task “${matched.title}” as completed?`,
        });
      }
      return finish({
        intent: 'complete_task',
        confidence: 0.5,
        fields: { query: targetPart, needsClarification: true },
        matches: tasks.slice(0, 5).map((t) => ({ id: t.id, label: t.title })),
        prompt: tasks.length ? 'Which open task do you want to complete? Choose one below.' : 'You have no open tasks to complete.',
      });
    }

    // 5. Log a habit
    if (/\b(?:habit|streak|aadat|palakam)\b/i.test(transcript) && /\b(?:log|complete|did|done|mark|record|karo|done)\b/i.test(transcript)) {
      const targetPart = transcript.replace(/^.*?\b(?:log|complete|did|done|mark|record)\b(?:\s+(?:my\s+)?(?:habit|aadat))?\s*/i, '').replace(/\b(?:habit|aadat)\b/gi, '').trim();
      const habits = await prisma.habit.findMany({ where: { userId, deletedAt: null, archivedAt: null } });
      const matched = matchByTitle(habits, targetPart);
      if (matched) {
        return finish({
          intent: 'log_habit',
          confidence: 0.88,
          fields: { habitId: matched.id, name: matched.name, date: today, value: Number(matched.target) },
          matches: [{ id: matched.id, label: matched.name }],
          prompt: `Log “${matched.name}” as ${Number(matched.target)} ${matched.unit} for today?`,
        });
      }
      return finish({
        intent: 'log_habit',
        confidence: 0.7,
        fields: { query: targetPart, date: today },
        matches: habits.slice(0, 5).map((h) => ({ id: h.id, label: h.name })),
        prompt: habits.length ? 'Log the whole habit as done? Choose one below.' : 'You have no active habits yet.',
      });
    }

    // 6. Goal progress
    if (/\b(?:goal|target|laksya)\b/i.test(transcript) && /\b(?:add|log|update|progress|contribute|increase)\b/i.test(transcript)) {
      const amountMatch = transcript.match(/\b(?:add|log|update|contribute|increase)\s+([\d,.]+)\s*([a-zA-Z%]*)/i);
      const goalPart = transcript.replace(/^.*?\b(?:to|on|for|in)\b/i, '').replace(/\b(?:goal|target|laksya)\b/gi, '').replace(/[\d,.]+/g, '').trim();
      const goals = await prisma.goal.findMany({ where: { userId, deletedAt: null, status: 'active' } });
      const amount = amountMatch?.[1] ? Number(amountMatch[1].replace(/,/g, '')) : undefined;
      const matched = matchByTitle(goals, goalPart) ?? (goals.length === 1 ? goals[0] : undefined);
      if (matched && amount && Number.isFinite(amount)) {
        return finish({
          intent: 'update_goal',
          confidence: 0.84,
          fields: { goalId: matched.id, title: matched.title, delta: amount, unit: amountMatch?.[2] || matched.unit, date: today },
          matches: [{ id: matched.id, label: matched.title }],
          prompt: `Add ${amount} ${matched.unit} to goal “${matched.title}”?`,
        });
      }
      return finish({
        intent: 'update_goal',
        confidence: 0.55,
        fields: { goalQuery: goalPart, amount: amount ?? null, needsClarification: true },
        matches: goals.slice(0, 5).map((g) => ({ id: g.id, label: g.title })),
        prompt: goals.length ? 'Which goal should I update, and by how much?' : 'You have no active goals yet.',
      });
    }

    // 7. Create a task
    const taskMatch =
      transcript.match(/\b(?:add|create|make|new)\s+(?:a\s+)?(?:task|todo|kaam)\s*(?:to\s+|:)?\s*(.+)/i) ??
      transcript.match(/\b(?:task|kaam)\s+(?:add|create|banao|jodo)\s*(?:karo|kar do)?\s*[:\-]?\s*(.*)/i);
    if (taskMatch) {
      const raw = taskMatch[1]?.trim() ?? '';
      const timeParsed = parseTime(raw);
      const dayParsed = parseDayWord(timeParsed.rest, today);
      const priorityMatch = raw.match(/\b(?:priority\s+)?(low|medium|high|urgent)\b/i);
      const title = cleanTitle(dayParsed.rest.replace(/\b(?:priority\s+)?(?:low|medium|high|urgent)\b/gi, ''));
      if (!title) {
        return finish({ intent: 'create_task', confidence: 0.5, fields: { needsTitle: true }, prompt: 'What is the task title?' });
      }
      return finish({
        intent: 'create_task',
        confidence: 0.9,
        fields: {
          title,
          dueOn: dayParsed.date,
          priority: priorityMatch?.[1]?.toLowerCase() ?? 'medium',
          ...(timeParsed.time ? { dueAt: zonedDateTimeToUtc(dayParsed.date, timeParsed.time, timezone).toISOString() } : {}),
        },
        prompt: `Add task “${title}” for ${dayParsed.date}${timeParsed.time ? ` at ${timeParsed.time}` : ''}?`,
      });
    }

    // 8. Queries / summaries are not destructive; still guide user to the right screen.
    const nav = NAV_ROUTES.find((n) => n.words.test(lower));
    if (nav && /^(?:show|what|how|my|list|open|view|check)\b/i.test(lower)) {
      return finish({
        intent: 'navigate',
        confidence: 0.72,
        fields: { route: nav.route },
        prompt: `Open ${nav.title} to review that?`,
      });
    }

    return finish({
      intent: 'unknown',
      confidence: 0.2,
      fields: {},
      prompt: 'I could not understand that command. Try “add task Call the bank tomorrow”, “spent 250 on lunch”, “log habit meditation” or “remind me to pay rent tomorrow at 9 am”.',
    });
  }),
);
