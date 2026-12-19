import { todayInTimezone } from '@lifepilot/shared';

export const inr = (value: number | string | null | undefined, options: { compact?: boolean } = {}) => {
  const n = Number(value ?? 0);
  if (options.compact && Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (options.compact && Math.abs(n) >= 1000) return `₹${(n / 1000).toFixed(1)}k`;
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: Number.isInteger(n) ? 0 : 2, minimumFractionDigits: 0 }).format(Number.isFinite(n) ? n : 0);
};
export const number = (value: number | string | null | undefined, digits = 0) => Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: digits });
export const today = (timezone = 'Asia/Kolkata') => todayInTimezone(timezone);
export function formatDate(value: string | Date | null | undefined, style: 'short' | 'long' | 'day' = 'short'): string {
  if (!value) return '—';
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value as string);
  if (Number.isNaN(date.getTime())) return String(value);
  if (style === 'day') return new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).format(date);
  if (style === 'long') return new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}
export function formatTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' }).format(date);
}
export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${formatDate(date)} · ${formatTime(date)}`;
}
export function relativeDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value as string);
  const now = new Date();
  const diff = Math.round((date.getTime() - now.getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return formatDate(value);
}
export function monthKey(date = new Date()): string {
  return todayInTimezone('Asia/Kolkata').slice(0, 7);
}
export function dateAtLocal(date: string, time = '09:00', timezone = 'Asia/Kolkata'): Date {
  // Construct UTC instant from local date/time in given timezone (default Asia/Kolkata is UTC+5:30).
  const offset = timezone === 'Asia/Kolkata' ? '+05:30' : 'Z';
  return new Date(`${date}T${time}:00${offset}`);
}
export const initials = (name?: string | null) => (name ?? 'P').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || 'P';
export const plural = (count: number, word: string, pluralWord?: string) => `${count} ${count === 1 ? word : pluralWord ?? `${word}s`}`;
export const trimText = (value: string, max = 80) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);
