import { NativeModules, Platform } from 'react-native';

const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');
const localhostUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/;

function devServerHost(): string | null {
  const sourceCode = (NativeModules as { SourceCode?: { scriptURL?: string } }).SourceCode;
  const scriptURL = sourceCode?.scriptURL;
  if (!scriptURL) return null;
  const match = /^https?:\/\/([^/:]+)/.exec(scriptURL);
  const host = match?.[1];
  return host && host !== 'localhost' && host !== '127.0.0.1' ? host : null;
}

function resolveApiBaseUrl(): string {
  if (configuredApiUrl && !(Platform.OS !== 'web' && localhostUrl.test(configuredApiUrl))) return configuredApiUrl;
  if (Platform.OS === 'web') return configuredApiUrl || 'http://localhost:4000/v1';
  // On phones/emulators `localhost` points at the device itself. Prefer the Metro host when available,
  // otherwise fall back to the Android emulator loopback alias.
  const host = devServerHost() ?? (Platform.OS === 'android' ? '10.0.2.2' : 'localhost');
  return `http://${host}:4000/v1`;
}

export const API_BASE_URL = resolveApiBaseUrl();

let authToken: string | null = null;
export function setAuthToken(token: string | null) { authToken = token; }
export function getAuthToken() { return authToken; }

export class ApiError extends Error {
  status: number;
  code: string;
  fieldErrors?: Record<string, string[]>;
  details?: unknown;
  constructor(status: number, code: string, message: string, fieldErrors?: Record<string, string[]>, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.details = details;
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.fieldErrors) {
      const first = Object.values(error.fieldErrors)[0]?.[0];
      if (first) return first;
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

export function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'NETWORK_ERROR';
}

export function makeIdempotencyKey(prefix = 'm'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  token?: string | null;
  signal?: AbortSignal;
  timeoutMs?: number;
  authRetry?: boolean;
}

export async function rawRequest<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
  const headers: Record<string, string> = { Accept: 'application/json', ...(options.headers ?? {}) };
  const token = options.token !== undefined ? options.token : authToken;
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (options.body instanceof FormData || typeof options.body === 'string' || options.body instanceof Uint8Array || options.body instanceof ArrayBuffer) {
    body = options.body as BodyInit;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
    body = JSON.stringify(options.body);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
  const onAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', onAbort);
  }
  try {
    const response = await fetch(url, { method: options.method ?? 'GET', headers, body, signal: controller.signal });
    const text = await response.text();
    let json: unknown = null;
    if (text) {
      try { json = JSON.parse(text); } catch { json = text; }
    }
    if (!response.ok) {
      const err = (json as { error?: { code?: string; message?: string; fieldErrors?: Record<string, string[]>; details?: unknown } } | null)?.error;
      if (response.status === 401 && token && !options.authRetry && !path.startsWith('http')) {
        try {
          const auth = await import('./auth');
          if (auth.supabase) {
            const { data } = await auth.supabase.auth.refreshSession();
            const refreshedToken = data.session?.access_token;
            if (refreshedToken) {
              setAuthToken(refreshedToken);
              const state = auth.useAuthStore.getState();
              if (state.userId && state.mode === 'supabase') {
                await state.setSession({ token: refreshedToken, userId: state.userId, name: state.name, email: state.email, mode: 'supabase' });
              }
              return await rawRequest<T>(path, { ...options, token: refreshedToken, authRetry: true });
            }
          }
        } catch {
          // Keep the original API authentication error if refresh or retry fails.
        }
      }
      throw new ApiError(response.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Request failed (${response.status})`, err?.fieldErrors, err?.details);
    }
    return json as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError(0, 'TIMEOUT', 'The request timed out. Check your connection and try again.');
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'You appear to be offline. Your changes can be saved and synced later.');
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

export const api = {
  get: <T = unknown>(path: string, options?: RequestOptions) => rawRequest<T>(path, { ...options, method: 'GET' }),
  post: <T = unknown>(path: string, body?: unknown, options?: RequestOptions) => rawRequest<T>(path, { ...options, method: 'POST', body }),
  put: <T = unknown>(path: string, body?: unknown, options?: RequestOptions) => rawRequest<T>(path, { ...options, method: 'PUT', body }),
  patch: <T = unknown>(path: string, body?: unknown, options?: RequestOptions) => rawRequest<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T = unknown>(path: string, options?: RequestOptions) => rawRequest<T>(path, { ...options, method: 'DELETE' }),
};

export async function downloadBinary(path: string, options: RequestOptions = {}): Promise<ArrayBuffer> {
  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  const token = options.token !== undefined ? options.token : authToken;
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(url, { method: options.method ?? 'GET', headers });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server.');
  }
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let code = 'HTTP_ERROR';
    try {
      const json = (await response.json()) as { error?: { code?: string; message?: string } };
      message = json.error?.message ?? message;
      code = json.error?.code ?? code;
    } catch { /* ignore */ }
    throw new ApiError(response.status, code, message);
  }
  return response.arrayBuffer();
}

export function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}
