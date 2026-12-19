import { dateAtLocal, formatDate, initials, inr, number, plural, today, trimText } from '../src/lib/format';

describe('mobile formatting helpers', () => {
  it('formats INR values with Indian grouping and compact units', () => {
    expect(inr(1500)).toBe('₹1,500');
    expect(inr('250.5')).toBe('₹250.5');
    expect(inr(undefined)).toBe('₹0');
    expect(inr(150000, { compact: true })).toBe('₹1.5L');
    expect(inr(2500, { compact: true })).toBe('₹2.5k');
    expect(number(123456)).toBe('1,23,456');
  });

  it('formats date-only strings without off-by-one drift', () => {
    expect(formatDate('2026-12-18')).toContain('2026');
    expect(formatDate('2026-12-18')).toContain('Dec');
    expect(formatDate(null)).toBe('—');
    expect(formatDate('not-a-date')).toBe('not-a-date');
  });

  it('builds local wall-clock instants for reminders', () => {
    expect(dateAtLocal('2026-12-18', '09:00').toISOString()).toBe('2026-12-18T03:30:00.000Z');
    expect(dateAtLocal('2026-12-18', '09:00', 'UTC').toISOString()).toBe('2026-12-18T09:00:00.000Z');
  });

  it('provides name, plural and trimming helpers', () => {
    expect(initials('Ananya Rao')).toBe('AR');
    expect(initials('')).toBe('P');
    expect(plural(1, 'task')).toBe('1 task');
    expect(plural(3, 'task')).toBe('3 tasks');
    expect(plural(2, 'entry', 'entries')).toBe('2 entries');
    expect(trimText('LifePilot helps you plan calmly', 12)).toBe('LifePilot h…');
    expect(today('UTC')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
