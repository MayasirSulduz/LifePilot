export function todayInTimezone(timezone = 'Asia/Kolkata', now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    return `${year}-${month}-${day}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function monthKeyFromDate(date: string): string {
  return date.slice(0, 7);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dayOfWeek(date: string): number {
  return new Date(`${date}T00:00:00.000Z`).getUTCDay();
}

export function isScheduledOn(schedule: { frequency: string; interval?: number; weekdays?: number[]; dayOfMonth?: number; endDate?: string; startDate?: string } | null | undefined, date: string, anchorDate?: string): boolean {
  if (!schedule) return true;
  if (schedule.endDate && date > schedule.endDate) return false;
  const freq = schedule.frequency;
  const interval = Math.max(1, schedule.interval ?? 1);
  const anchor = anchorDate ?? schedule.startDate ?? date;
  const daysBetween = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${anchor}T00:00:00Z`)) / 86400000);
  if (freq === 'daily') return daysBetween >= 0 && daysBetween % interval === 0;
  if (freq === 'weekly') {
    const days = schedule.weekdays && schedule.weekdays.length > 0 ? schedule.weekdays : [new Date(`${anchor}T00:00:00Z`).getUTCDay()];
    if (!days.includes(dayOfWeek(date))) return false;
    const anchorWeek = Math.floor(Date.parse(`${anchor}T00:00:00Z`) / (7 * 86400000));
    const dateWeek = Math.floor(Date.parse(`${date}T00:00:00Z`) / (7 * 86400000));
    return dateWeek >= anchorWeek && (dateWeek - anchorWeek) % interval === 0;
  }
  if (freq === 'monthly') {
    const targetDay = schedule.dayOfMonth ?? Number(anchor.slice(8, 10));
    const monthDiff = (Number(date.slice(0, 4)) - Number(anchor.slice(0, 4))) * 12 + (Number(date.slice(5, 7)) - Number(anchor.slice(5, 7)));
    return monthDiff >= 0 && monthDiff % interval === 0 && Number(date.slice(8, 10)) === targetDay;
  }
  return false;
}

export function nextOccurrenceDate(schedule: { frequency: string; interval?: number; weekdays?: number[]; dayOfMonth?: number; endDate?: string }, fromDate: string): string | null {
  for (let i = 0; i < 400; i += 1) {
    const candidate = addDays(fromDate, i);
    if (schedule.endDate && candidate > schedule.endDate) return null;
    if (isScheduledOn(schedule, candidate, fromDate)) return candidate;
  }
  return null;
}

export function formatCurrency(amount: number | string, currency = 'INR', locale = 'en-IN'): string {
  const value = typeof amount === 'string' ? Number(amount) : amount;
  return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function percent(value: number, total: number): number {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}
