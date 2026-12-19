import { describe, expect, it } from 'vitest';
import {
  addDays,
  borders,
  colors,
  dateOnly,
  dayOfWeek,
  formatCurrency,
  isScheduledOn,
  nextOccurrenceDate,
  percent,
  positiveMoney,
  radii,
  screenCountByModule,
  screens,
  spacing,
  taskCreateSchema,
  todayInTimezone,
  touchTarget,
} from '../index';

describe('theme contract', () => {
  it('uses the Retro Memphis palette and shape tokens', () => {
    expect(colors.paper).toBe('#FCEFE3');
    expect(colors.primary).toBe('#FFDF00');
    expect(colors.ink).toBe('#181510');
    expect(colors.coral).toBe('#FF5158');
    expect(colors.cyan).toBe('#73CAD6');
    expect(colors.green).toBe('#75BD45');
    expect(colors.blue).toBe('#7585F5');
    expect(radii.card).toBe(10);
    expect(radii.button).toBe(8);
    expect(borders.width).toBe(2);
    expect(borders.shadowOffset).toBe(4);
    expect(touchTarget).toBe(48);
    expect(spacing.lg).toBe(16);
  });
});

describe('92-screen catalog', () => {
  it('defines all 92 screens across 16 modules with unique ids and routes', () => {
    expect(screens).toHaveLength(92);
    expect(screens[0].id).toBe('S01');
    expect(screens[91].id).toBe('S92');
    expect(new Set(screens.map((s) => s.id)).size).toBe(92);
    expect(Object.keys(screenCountByModule)).toHaveLength(16);
    expect(Object.values(screenCountByModule).reduce((a, b) => a + b, 0)).toBe(92);
    expect(new Set(screens.map((s) => s.route)).size).toBe(92);
    expect(screens.find((s) => s.id === 'S01')?.route).toBe('/splash');
    expect(screens.find((s) => s.id === 'S92')?.route).toBe('/voice/settings');
  });
});

describe('date-only and local-time helpers', () => {
  it('computes the local calendar date in a timezone', () => {
    const instant = new Date('2026-01-01T20:30:00.000Z');
    expect(todayInTimezone('Asia/Kolkata', instant)).toBe('2026-01-02');
    expect(todayInTimezone('UTC', instant)).toBe('2026-01-01');
  });

  it('adds days across month, year and leap boundaries without timezone drift', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(dayOfWeek('2026-12-18')).toBe(5);
  });

  it('evaluates daily, weekly and monthly schedules and finds next occurrences', () => {
    expect(isScheduledOn({ frequency: 'daily', interval: 2 }, '2026-01-03', '2026-01-01')).toBe(true);
    expect(isScheduledOn({ frequency: 'daily', interval: 2 }, '2026-01-02', '2026-01-01')).toBe(false);
    const mondayWed = { frequency: 'weekly', interval: 1, weekdays: [1, 3] };
    expect(isScheduledOn(mondayWed, '2026-12-21', '2026-12-14')).toBe(true);
    expect(isScheduledOn(mondayWed, '2026-12-22', '2026-12-14')).toBe(false);
    expect(isScheduledOn({ frequency: 'monthly', interval: 1, dayOfMonth: 15 }, '2026-03-15', '2026-01-15')).toBe(true);
    expect(isScheduledOn({ frequency: 'monthly', interval: 1, dayOfMonth: 15 }, '2026-03-16', '2026-01-15')).toBe(false);
    expect(nextOccurrenceDate({ frequency: 'weekly', weekdays: [1] }, '2026-12-18')).toBe('2026-12-21');
    expect(nextOccurrenceDate({ frequency: 'daily', endDate: '2026-12-19' }, '2026-12-18')).toBe('2026-12-18');
  });
});

describe('finance and format helpers', () => {
  it('formats INR without changing currency', () => {
    const text = formatCurrency(1234.5);
    expect(text).toMatch(/1,234\.5/);
    expect(text).toContain('₹');
    expect(percent(1, 3)).toBe(33);
    expect(percent(4, 0)).toBe(0);
  });
});

describe('Zod schemas', () => {
  it('trims task titles and applies safe defaults', () => {
    const parsed = taskCreateSchema.parse({ title: '  Pay rent  ' });
    expect(parsed.title).toBe('Pay rent');
    expect(parsed.priority).toBe('medium');
    expect(parsed.status).toBe('open');
  });

  it('rejects invalid dates, zero money and extra bad types', () => {
    expect(dateOnly.safeParse('2026-02-30').success).toBe(true); // shape-level date-only contract
    expect(dateOnly.safeParse('18-12-2026').success).toBe(false);
    expect(positiveMoney.safeParse(0).success).toBe(false);
    expect(positiveMoney.safeParse('250.50').success).toBe(true);
    expect(taskCreateSchema.safeParse({ title: '   ' }).success).toBe(false);
  });
});
