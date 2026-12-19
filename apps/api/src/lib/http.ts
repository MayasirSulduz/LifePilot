import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError, type ZodType } from 'zod';
import { errorCodes } from '@lifepilot/shared';

export class ApiError extends Error {
  status: number;
  code: string;
  fieldErrors?: Record<string, string[]>;
  details?: unknown;

  constructor(status: number, code: string, message: string, fieldErrors?: Record<string, string[]>, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.details = details;
  }
}

export const badRequest = (message: string, fieldErrors?: Record<string, string[]>) =>
  new ApiError(400, errorCodes.VALIDATION_ERROR, message, fieldErrors);
export const unauthorized = (message = 'Authentication required.') => new ApiError(401, errorCodes.UNAUTHENTICATED, message);
export const forbidden = (message = 'You do not have permission to perform this action.') => new ApiError(403, errorCodes.FORBIDDEN, message);
export const notFound = (what = 'Resource') => new ApiError(404, errorCodes.NOT_FOUND, `${what} not found.`);
export const conflict = (code: string, message: string, details?: unknown) => new ApiError(409, code, message, undefined, details);

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function validate<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw fromZodError(result.error);
  }
  return result.data;
}

export function fromZodError(error: ZodError): ApiError {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join('.') : '_form';
    if (!fieldErrors[key]) fieldErrors[key] = [];
    fieldErrors[key].push(issue.message);
  }
  return new ApiError(400, errorCodes.VALIDATION_ERROR, 'Request validation failed.', fieldErrors);
}

export function assertVersion(current: number, expected: number | undefined | null) {
  if (expected === undefined || expected === null) return;
  if (current !== expected) {
    throw new ApiError(409, errorCodes.VERSION_CONFLICT, 'This record was changed elsewhere. Refresh and try again.', undefined, {
      currentVersion: current,
      expectedVersion: expected,
    });
  }
}

export interface PageOptions {
  cursor?: string;
  limit: number;
}

export function pageOptions(query: Record<string, unknown>): PageOptions {
  const rawLimit = typeof query.limit === 'string' ? Number.parseInt(query.limit, 10) : 20;
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 20;
  const cursor = typeof query.cursor === 'string' && query.cursor.length > 0 ? query.cursor : undefined;
  return { cursor, limit };
}

export function paginationArgs(page: PageOptions) {
  return {
    take: page.limit + 1,
    ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
  };
}

export function paginated<T extends { id: string }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  return {
    data: data.map(serialize),
    nextCursor: hasMore ? data[data.length - 1]?.id ?? null : null,
  };
}

export function paginatedCustom<T>(rows: T[], limit: number, cursorOf: (row: T) => string) {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore && data.length > 0 ? cursorOf(data[data.length - 1] as T) : null;
  return { data: data.map(serialize), nextCursor };
}

export function serialize(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Prisma.Decimal.isDecimal(value)) return Number(value.toString());
  if (Array.isArray(value)) return value.map(serialize);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      out[key] = serialize(nested);
    }
    return out;
  }
  return value;
}

export function dataResponse<T>(res: Response, value: T, status = 200) {
  return res.status(status).json({ data: serialize(value) });
}

export function firstParam(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

export function parseBooleanQuery(value: unknown): boolean | undefined {
  const text = firstParam(value);
  if (text === undefined) return undefined;
  if (['1', 'true', 'yes'].includes(text.toLowerCase())) return true;
  if (['0', 'false', 'no'].includes(text.toLowerCase())) return false;
  return undefined;
}

export function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function monthStart(month: string): Date {
  return dateOnly(`${month.slice(0, 7)}-01`);
}

export function monthRange(month: string): { start: Date; endExclusive: Date } {
  const start = monthStart(month);
  const endExclusive = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  return { start, endExclusive };
}

export function startOfDay(value: string): Date {
  return dateOnly(value);
}

export function addDaysToDate(value: string, days: number): string {
  const d = dateOnly(value);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function randomTicket(prefix: string): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `${prefix}-${out}`;
}

export function daysAgo(n: number): Date {
  return new Date(Date.now() - n * 86400000);
}

export { errorCodes };
