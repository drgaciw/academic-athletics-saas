import { Hono } from 'hono';
import { Logger, requestLogger, redactSensitiveData } from '../utils/logging';
import { HttpClient } from '../utils/http';
import { SlidingWindowRateLimiter } from '../utils/rateLimit';

describe('logging utilities', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('defaults prettyPrint to true only when NODE_ENV === development', () => {
    process.env.NODE_ENV = 'test';
    const testLogger = new Logger({ serviceName: 'svc' });
    testLogger.info('compact');
    expect(logSpy.mock.calls[0][0]).not.toContain('\n');

    logSpy.mockClear();
    process.env.NODE_ENV = 'development';
    const devLogger = new Logger({ serviceName: 'svc' });
    devLogger.info('pretty');
    expect(logSpy.mock.calls[0][0]).toContain('\n');
  });

  it('safely serializes BigInt and circular references in Logger', () => {
    process.env.NODE_ENV = 'test';
    const logger = new Logger({ serviceName: 'svc' });
    const cyclic: Record<string, unknown> = { count: BigInt(42) };
    cyclic.self = cyclic;

    expect(() => logger.info('complex', cyclic)).not.toThrow();
    const output = logSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(parsed.metadata.count).toBe('42');
    expect(parsed.metadata.self).toBe('[Circular]');
  });

  it('redactSensitiveData is cycle-safe and preserves arrays', () => {
    const obj: Record<string, unknown> = {
      password: 'secret-value',
      items: [
        { token: 'tok-1', name: 'a' },
        { token: 'tok-2', name: 'b' },
      ],
      tags: ['x', 'y'],
    };
    obj.self = obj;

    const redacted = redactSensitiveData(obj);
    expect(redacted.password).toBe('***REDACTED***');
    expect(redacted.self).toBe('[Circular]');
    expect(Array.isArray(redacted.items)).toBe(true);
    expect(redacted.items).toEqual([
      { token: '***REDACTED***', name: 'a' },
      { token: '***REDACTED***', name: 'b' },
    ]);
    expect(redacted.tags).toEqual(['x', 'y']);
  });

  it('requestLogger skips /health by default and redacts sensitive query params', async () => {
    process.env.NODE_ENV = 'test';
    const logger = new Logger({ serviceName: 'svc' });
    const app = new Hono();
    app.use('*', requestLogger(logger));
    app.get('/health', (c) => c.json({ ok: true }));
    app.get('/api/callback', (c) => c.json({ ok: true }));

    const healthRes = await app.request('/health');
    expect(healthRes.status).toBe(200);
    expect(logSpy).not.toHaveBeenCalled();

    const cbRes = await app.request(
      '/api/callback?token=abc&secret=xyz&password=pw&email=a@b.com&apiKey=k1&code=oauth123&page=1'
    );
    expect(cbRes.status).toBe(200);
    expect(logSpy).toHaveBeenCalled();

    const incomingLog = JSON.parse(logSpy.mock.calls[0][0] as string);
    expect(incomingLog.metadata.query).toEqual({
      token: '***REDACTED***',
      secret: '***REDACTED***',
      password: '***REDACTED***',
      email: '***REDACTED***',
      apiKey: '***REDACTED***',
      code: '***REDACTED***',
      page: '1',
    });
  });
});

describe('HttpClient abort timer cleanup', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('clears timeout timer immediately after fetch completes without leaking handles', async () => {
    const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
    global.fetch = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    ) as unknown as typeof fetch;

    const client = new HttpClient({ baseURL: 'https://example.com', timeout: 60_000, maxRetries: 0 });
    const res = await client.get<{ ok: boolean }>('/test');
    expect(res.data.ok).toBe(true);
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });
});

describe('SlidingWindowRateLimiter', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('deletes keys when all timestamps expire and enforces maxEntries cap', () => {
    let now = 1_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);

    const limiter = new SlidingWindowRateLimiter(5, 1_000, 3);
    limiter.check('k1');
    limiter.check('k2');
    limiter.check('k3');
    expect(limiter.size).toBe(3);

    // Adding k4 when none expired should evict oldest to stay <= maxEntries
    limiter.check('k4');
    expect(limiter.size).toBe(3);

    // Advance past window so entries expire
    now += 2_000;
    // Checking k4 cleans old requests; if k4 had 0 remaining before push it would delete then re-add
    // Checking a key after expiry via cleanup/check removes expired keys
    limiter.check('k5');
    expect(limiter.size).toBeLessThanOrEqual(3);

    // Explicitly verify empty key is deleted when window expires and limit is 0 (not allowed)
    const zeroLimiter = new SlidingWindowRateLimiter(0, 1_000, 10);
    zeroLimiter.check('ephemeral');
    expect(zeroLimiter.size).toBe(0);
  });
});
