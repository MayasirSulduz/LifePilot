import { ApiError, api, errorMessage, setAuthToken } from '../src/lib/api';

function mockResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as unknown as Response;
}

describe('mobile API client', () => {
  const originalFetch = global.fetch;
  beforeEach(() => { setAuthToken(null); });
  afterEach(() => { global.fetch = originalFetch; setAuthToken(null); });

  it('sends bearer auth, parses data and keeps the /v1 base path', async () => {
    const fetchMock = jest.fn(async () => mockResponse(200, { data: [{ id: 't1' }] }));
    global.fetch = fetchMock as unknown as typeof fetch;
    setAuthToken('dev-token');
    const res = await api.get<{ data: Array<{ id: string }> }>('/tasks');
    expect(res.data[0].id).toBe('t1');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/v1\/tasks$/);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer dev-token');
    expect(init.method).toBe('GET');
  });

  it('serializes JSON bodies and parses structured API errors', async () => {
    const fetchMock = jest.fn(async () => mockResponse(422, { error: { code: 'VALIDATION_ERROR', message: 'Title is required', fieldErrors: { title: ['Title is required'] } } }));
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(api.post('/tasks', { title: '' })).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR', message: 'Title is required' });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe(JSON.stringify({ title: '' }));
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    try { await api.post('/tasks', { title: '' }); } catch (e) { expect(e).toBeInstanceOf(ApiError); expect(errorMessage(e)).toBe('Title is required'); }
  });

  it('turns network failures into an offline-friendly error', async () => {
    global.fetch = jest.fn(async () => { throw new TypeError('Network request failed'); }) as unknown as typeof fetch;
    await expect(api.get('/tasks')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });
});
