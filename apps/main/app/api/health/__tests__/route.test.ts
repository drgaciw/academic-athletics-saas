import * as healthRoute from '../route';
import { GET } from '../route';

describe('GET /api/health', () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.STUDENT_PORTAL_URL;
    delete process.env.ADMIN_PORTAL_URL;
    delete process.env.DOCS_APP_URL;
    global.fetch = jest.fn().mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('exports dynamic = force-dynamic', () => {
    expect((healthRoute as { dynamic?: string }).dynamic).toBe('force-dynamic');
  });

  it('checks student and admin health endpoints using their Next.js basePaths with no-store caching', async () => {
    const cancelSpy = jest.fn().mockResolvedValue(undefined);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      body: { cancel: cancelSpy },
    });

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(body.overall).toBe('healthy');
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:3001/student/api/health',
      expect.objectContaining({ cache: 'no-store' })
    );
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:3002/admin/api/health',
      expect.objectContaining({ cache: 'no-store' })
    );
    expect(cancelSpy).toHaveBeenCalledTimes(2);
    expect(body.zones.map((z: { zone: string }) => z.zone)).toEqual(['student', 'admin']);
  });

  it('includes optional docs zone only when DOCS_APP_URL is configured', async () => {
    process.env.DOCS_APP_URL = 'http://localhost:3003';

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:3003/docs/api/health',
      expect.any(Object)
    );
    expect(body.zones.map((z: { zone: string }) => z.zone)).toEqual(['student', 'admin', 'docs']);
  });

  it('returns 503 with Cache-Control: no-store, max-age=0 when any configured zone is unhealthy', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false });

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(body.overall).toBe('degraded');
  });

  it('clears timeout in finally and sanitizes error messages in production', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
    const abortErr = new Error('The operation was aborted at 10.0.0.5:3001');
    abortErr.name = 'AbortError';

    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(abortErr)
      .mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.6:3002'));

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(2);
    expect(body.zones[0].error).toBe('timeout');
    expect(body.zones[1].error).toBe('unreachable');
  });
});
