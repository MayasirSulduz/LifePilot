import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { flushQueue, getQueue, mutateOrQueue } from '../src/lib/offline';

function okResponse() {
  return { ok: true, status: 200, text: async () => JSON.stringify({ data: { id: 'server-1' } }) } as unknown as Response;
}

describe('offline mutation queue (web/AsyncStorage adapter)', () => {
  const originalFetch = global.fetch;
  const originalOS = Platform.OS;

  beforeEach(async () => {
    await AsyncStorage.clear();
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  });

  it('queues a mutation with an Idempotency-Key when the network is down, then replays it', async () => {
    global.fetch = jest.fn(async () => { throw new TypeError('offline'); }) as unknown as typeof fetch;
    const result = await mutateOrQueue('/tasks', 'POST', { title: 'Buy milk' }, { label: 'Add task' });
    expect(result.queued).toBe(true);
    const queue = await getQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ method: 'POST', path: '/tasks', label: 'Add task' });
    expect(queue[0].headers['Idempotency-Key']).toMatch(/^m-/);

    const fetchMock = jest.fn(async () => okResponse());
    global.fetch = fetchMock as unknown as typeof fetch;
    const flushed = await flushQueue();
    expect(flushed).toEqual({ synced: 1, remaining: 0 });
    expect(await getQueue()).toHaveLength(0);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe(queue[0].headers['Idempotency-Key']);
  });

  it('does not queue when the request succeeds and preserves server data', async () => {
    const fetchMock = jest.fn(async () => okResponse());
    global.fetch = fetchMock as unknown as typeof fetch;
    const result = await mutateOrQueue<{ data: { id: string } }>('/tasks', 'POST', { title: 'Now' });
    expect(result.queued).toBe(false);
    expect(result.data?.data.id).toBe('server-1');
    expect(await getQueue()).toHaveLength(0);
  });
});
