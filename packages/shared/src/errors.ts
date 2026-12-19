export const errorCodes = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  DUPLICATE: 'DUPLICATE',
  RATE_LIMITED: 'RATE_LIMITED',
  IDEMPOTENCY_MISMATCH: 'IDEMPOTENCY_MISMATCH',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  REAUTH_REQUIRED: 'REAUTH_REQUIRED',
  AI_NOT_CONFIGURED: 'AI_NOT_CONFIGURED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof errorCodes)[keyof typeof errorCodes];

export interface ApiErrorBody {
  error: {
    code: ErrorCode | string;
    message: string;
    fieldErrors?: Record<string, string[]>;
    requestId: string;
    details?: unknown;
  };
}

export interface PaginatedResponse<T> {
  data: T[];
  nextCursor: string | null;
}

export interface ApiSuccessResponse<T> {
  data: T;
}
