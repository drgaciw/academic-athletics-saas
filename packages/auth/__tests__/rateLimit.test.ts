import { Hono } from 'hono';
import {
  MemoryRateLimitStore,
  rateLimitMiddleware,
} from '../middleware/rateLimit';

describe('MemoryRateLimitStore', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('enforces maxEntries cap by sweeping expired entries first, then evicting oldest', async () => {
    let now = 10_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);

    const store = new MemoryRateLimitStore(1_000, { maxEntries: 2 });
    try {
      await store.increment('k1');
      await store.increment('k2');
      expect(await store.get('k1')).toBe(1);
      expect(await store.get('k2')).toBe(1);

      // Adding k3 when none expired evicts oldest (k1)
      await store.increment('k3');
      expect(await store.get('k1')).toBe(0);
      expect(await store.get('k2')).toBe(1);
      expect(await store.get('k3')).toBe(1);

      // Expire all, then add k4 and k5
      now += 2_000;
      await store.increment('k4');
      await store.increment('k5');
      expect(await store.get('k4')).toBe(1);
      expect(await store.get('k5')).toBe(1);
    } finally {
      store.destroy();
    }
  });

  it('supports destroy() to clear interval timer and entries', async () => {
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
    const store = new MemoryRateLimitStore(5_000);
    await store.increment('user:1');
    expect(await store.get('user:1')).toBe(1);

    store.destroy();
    expect(clearIntervalSpy).toHaveBeenCalled();
    expect(await store.get('user:1')).toBe(0);
  });
});

describe('rateLimitMiddleware', () => {
  const originalVercel = process.env.VERCEL;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalVercel === undefined) {
      delete process.env.VERCEL;
    } else {
      process.env.VERCEL = originalVercel;
    }
  });

  it('forwards options.message, uses RATE_LIMIT_EXCEEDED error code, and clamps Retry-After >= 1', async () => {
    // Both requests must land in the same window even on a busy CI runner.
    jest.spyOn(Date, 'now').mockReturnValue(10_000);
    const store = new MemoryRateLimitStore(10);
    const app = new Hono();
    app.use(
      '*',
      rateLimitMiddleware({
        windowMs: 10,
        max: 1,
        store,
        message: 'Custom AI rate limit message',
      })
    );
    app.get('/test', (c) => c.json({ ok: true }));

    try {
      const r1 = await app.request('/test');
      expect(r1.status).toBe(200);

      // Override getTimeUntilReset to 0 to verify Retry-After clamping to >= 1
      jest.spyOn(store, 'getTimeUntilReset').mockResolvedValue(0);

      const r2 = await app.request('/test');
      expect(r2.status).toBe(429);
      const body = (await r2.json()) as { error: { code: string; message: string; retryAfter: number } };
      expect(body.error.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(body.error.message).toBe('Custom AI rate limit message');
      expect(body.error.retryAfter).toBeGreaterThanOrEqual(1);
      expect(Number(r2.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    } finally {
      store.destroy();
    }
  });

  it('does not trust spoofable X-Forwarded-For by default when trustProxy is false', async () => {
    delete process.env.VERCEL;
    const store = new MemoryRateLimitStore(60_000);
    const app = new Hono();
    app.use('*', rateLimitMiddleware({ max: 1, store }));
    app.get('/limited', (c) => c.json({ ok: true }));

    try {
      const r1 = await app.request('/limited', {
        headers: { 'X-Forwarded-For': '1.1.1.1' },
      });
      expect(r1.status).toBe(200);

      // Spoofing a different X-Forwarded-For must NOT bypass rate limit when trustProxy is false
      const r2 = await app.request('/limited', {
        headers: { 'X-Forwarded-For': '2.2.2.2' },
      });
      expect(r2.status).toBe(429);
    } finally {
      store.destroy();
    }
  });

  it('uses X-Forwarded-For when trustProxy is true or VERCEL is set', async () => {
    const store = new MemoryRateLimitStore(60_000);
    const app = new Hono();
    app.use('*', rateLimitMiddleware({ max: 1, store, trustProxy: true }));
    app.get('/limited', (c) => c.json({ ok: true }));

    try {
      const r1 = await app.request('/limited', {
        headers: { 'X-Forwarded-For': '10.0.0.1' },
      });
      expect(r1.status).toBe(200);

      const r2 = await app.request('/limited', {
        headers: { 'X-Forwarded-For': '10.0.0.2' },
      });
      expect(r2.status).toBe(200);

      const r3 = await app.request('/limited', {
        headers: { 'X-Forwarded-For': '10.0.0.1' },
      });
      expect(r3.status).toBe(429);
    } finally {
      store.destroy();
    }
  });

  it('enables trustProxy by default when VERCEL=1', async () => {
    process.env.VERCEL = '1';
    const store = new MemoryRateLimitStore(60_000);
    const app = new Hono();
    app.use('*', rateLimitMiddleware({ max: 1, store }));
    app.get('/vercel', (c) => c.json({ ok: true }));

    try {
      const r1 = await app.request('/vercel', {
        headers: { 'X-Forwarded-For': '198.51.100.1' },
      });
      const r2 = await app.request('/vercel', {
        headers: { 'X-Forwarded-For': '198.51.100.2' },
      });
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
    } finally {
      store.destroy();
    }
  });
});
