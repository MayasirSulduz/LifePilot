import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { makeIdempotencyKey, rawRequest, isNetworkError } from './api';

export interface QueuedMutation {
  id: string;
  method: string;
  path: string;
  body: unknown;
  headers: Record<string, string>;
  createdAt: string;
  attempts: number;
  label: string;
  conflict?: { status: number; message: string; detectedAt: string };
}

const STORAGE_KEY = 'lifepilot.offline.queue.v1';
type Listener = (count: number) => void;
const listeners = new Set<Listener>();

function notify(count: number) { listeners.forEach((l) => l(count)); }
export function subscribeQueue(listener: Listener) { listeners.add(listener); return () => listeners.delete(listener); }

let sqliteDb: import('expo-sqlite').SQLiteDatabase | null = null;
let sqliteReady: Promise<void> | null = null;

async function ensureSqlite() {
  if (Platform.OS === 'web') return;
  if (!sqliteReady) {
    sqliteReady = (async () => {
      const SQLite = await import('expo-sqlite');
      sqliteDb = await SQLite.openDatabaseAsync('lifepilot.db');
      await sqliteDb.execAsync(`
        CREATE TABLE IF NOT EXISTS offline_queue (
          id TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cached_snapshots (
          key TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
    })();
  }
  await sqliteReady;
}

async function readQueue(): Promise<QueuedMutation[]> {
  if (Platform.OS === 'web') {
    try { return JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? '[]') as QueuedMutation[]; } catch { return []; }
  }
  await ensureSqlite();
  const rows = await sqliteDb!.getAllAsync<{ payload: string }>('SELECT payload FROM offline_queue ORDER BY created_at ASC');
  return rows.map((r) => { try { return JSON.parse(r.payload) as QueuedMutation; } catch { return null; } }).filter((x): x is QueuedMutation => Boolean(x));
}

async function writeQueue(items: QueuedMutation[]) {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } else {
    await ensureSqlite();
    await sqliteDb!.withTransactionAsync(async () => {
      await sqliteDb!.runAsync('DELETE FROM offline_queue');
      for (const item of items) await sqliteDb!.runAsync('INSERT OR REPLACE INTO offline_queue (id, payload, created_at) VALUES (?, ?, ?)', item.id, JSON.stringify(item), item.createdAt);
    });
  }
  notify(items.length);
}

export async function getQueue(): Promise<QueuedMutation[]> { return readQueue(); }

export async function enqueueMutation(input: { method: string; path: string; body?: unknown; headers?: Record<string, string>; label?: string }): Promise<QueuedMutation> {
  const item: QueuedMutation = {
    id: makeIdempotencyKey('offline'),
    method: input.method,
    path: input.path,
    body: input.body ?? null,
    headers: { ...(input.headers ?? {}), 'Idempotency-Key': input.headers?.['Idempotency-Key'] ?? makeIdempotencyKey('offline') },
    createdAt: new Date().toISOString(),
    attempts: 0,
    label: input.label ?? `${input.method} ${input.path}`,
  };
  if (Platform.OS !== 'web') {
    // SQLite is the primary offline store on devices.
  }
  const queue = await readQueue();
  queue.push(item);
  await writeQueue(queue);
  return item;
}

export async function cacheSnapshot(key: string, value: unknown) {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(`lifepilot.cache.${key}`, JSON.stringify(value));
    return;
  }
  await ensureSqlite();
  await sqliteDb!.runAsync(
    'INSERT INTO cached_snapshots (key, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at',
    key, JSON.stringify(value), new Date().toISOString(),
  );
}

export async function readSnapshot<T>(key: string): Promise<T | null> {
  try {
    if (Platform.OS === 'web') {
      const raw = await AsyncStorage.getItem(`lifepilot.cache.${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    }
    await ensureSqlite();
    const row = await sqliteDb!.getFirstAsync<{ payload: string }>('SELECT payload FROM cached_snapshots WHERE key = ?', key);
    return row ? (JSON.parse(row.payload) as T) : null;
  } catch { return null; }
}

export async function flushQueue(): Promise<{ synced: number; remaining: number }> {
  const queue = await readQueue();
  if (queue.length === 0) { notify(0); return { synced: 0, remaining: 0 }; }
  const remaining: QueuedMutation[] = [];
  let synced = 0;
  let stop = false;
  for (const item of queue) {
    if (stop) { remaining.push(item); continue; }
    try {
      await rawRequest(item.path, { method: item.method, body: item.body === null ? undefined : item.body, headers: item.headers, timeoutMs: 20_000 });
      synced += 1;
    } catch (error) {
      if (isNetworkError(error)) {
        remaining.push({ ...item, attempts: item.attempts + 1 });
        stop = true;
      } else if (error instanceof Error && 'status' in error && typeof (error as { status?: number }).status === 'number' && (error as { status: number }).status === 409) {
        const apiError = error as Error & { status: number; message: string };
        remaining.push({
          ...item,
          attempts: item.attempts + 1,
          conflict: { status: 409, message: apiError.message || 'This record changed while offline.', detectedAt: new Date().toISOString() },
        });
      } else if (error instanceof Error && 'status' in error && typeof (error as { status?: number }).status === 'number' && (error as { status: number }).status >= 400 && (error as { status: number }).status < 500) {
        // Permanent validation/auth conflict: drop rather than retry forever. Callers keep server state authoritative.
        synced += 1;
      } else {
        remaining.push({ ...item, attempts: item.attempts + 1 });
      }
    }
  }
  await writeQueue(remaining);
  return { synced, remaining: remaining.length };
}

export async function discardQueuedMutation(id: string): Promise<void> {
  const queue = await readQueue();
  await writeQueue(queue.filter((item) => item.id !== id));
}

export async function retryQueuedMutation(id: string): Promise<void> {
  const queue = await readQueue();
  await writeQueue(queue.map((item) => item.id === id ? { ...item, attempts: 0, conflict: undefined } : item));
  await flushQueue();
}

/** Runs a mutation immediately; if offline, queues it with an idempotency key and returns { queued: true }. */
export async function mutateOrQueue<T = unknown>(path: string, method: string, body?: unknown, options: { label?: string; headers?: Record<string, string>; timeoutMs?: number } = {}): Promise<{ queued: boolean; data?: T }> {
  const headers = { ...(options.headers ?? {}), 'Idempotency-Key': options.headers?.['Idempotency-Key'] ?? makeIdempotencyKey('m') };
  try {
    const data = await rawRequest<T>(path, { method, body, headers, timeoutMs: options.timeoutMs });
    return { queued: false, data };
  } catch (error) {
    if (isNetworkError(error) && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase())) {
      await enqueueMutation({ method, path, body, headers, label: options.label });
      return { queued: true };
    }
    throw error;
  }
}
