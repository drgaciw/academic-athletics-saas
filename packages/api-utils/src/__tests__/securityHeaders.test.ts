import { Hono } from 'hono';
import {
  securityHeadersMiddleware,
  parseAllowedOrigins,
  createErrorHandler,
  notFoundHandler,
} from '../index';

describe('securityHeadersMiddleware', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('sets all standard defensive security headers on 200 responses', async () => {
    process.env.NODE_ENV = 'development';
    const app = new Hono();
    app.use('*', securityHeadersMiddleware());
    app.get('/health', (c) => c.json({ ok: true }));

    const res = await app.request('/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
    expect(res.headers.get('Content-Security-Policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'"
    );
    expect(res.headers.get('X-Permitted-Cross-Domain-Policies')).toBe('none');
    expect(res.headers.get('Strict-Transport-Security')).toBeNull();
    expect(res.headers.get('Cache-Control')).toBeNull();
  });

  it('sets security headers on 404 and 500 error responses', async () => {
    const app = new Hono();
    app.use('*', securityHeadersMiddleware());
    app.onError(createErrorHandler());
    app.notFound(notFoundHandler());
    app.get('/boom', () => {
      throw new Error('boom');
    });

    const res404 = await app.request('/missing');
    expect(res404.status).toBe(404);
    expect(res404.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res404.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res404.headers.get('Content-Security-Policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'"
    );

    const res500 = await app.request('/boom');
    expect(res500.status).toBe(500);
    expect(res500.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res500.headers.get('X-Frame-Options')).toBe('DENY');
  });

  it('sets HSTS only in production by default or when explicitly enabled/disabled', async () => {
    process.env.NODE_ENV = 'production';
    const prodApp = new Hono();
    prodApp.use('*', securityHeadersMiddleware());
    prodApp.get('/ok', (c) => c.text('ok'));

    const prodRes = await prodApp.request('/ok');
    expect(prodRes.headers.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains'
    );

    const disabledApp = new Hono();
    disabledApp.use('*', securityHeadersMiddleware({ hsts: false }));
    disabledApp.get('/ok', (c) => c.text('ok'));
    const disabledRes = await disabledApp.request('/ok');
    expect(disabledRes.headers.get('Strict-Transport-Security')).toBeNull();

    process.env.NODE_ENV = 'test';
    const forcedApp = new Hono();
    forcedApp.use('*', securityHeadersMiddleware({ hsts: true }));
    forcedApp.get('/ok', (c) => c.text('ok'));
    const forcedRes = await forcedApp.request('/ok');
    expect(forcedRes.headers.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains'
    );
  });

  it('sets Cache-Control: no-store, max-age=0 on /api/ paths by default', async () => {
    const app = new Hono();
    app.use('*', securityHeadersMiddleware());
    app.get('/api/students', (c) => c.json({ items: [] }));
    app.get('/api/cached', (c) => {
      c.header('Cache-Control', 'public, max-age=60');
      return c.json({ items: [] });
    });
    app.get('/api/already-nostore', (c) => {
      c.header('Cache-Control', 'private, no-store');
      return c.json({ items: [] });
    });
    app.get('/api/stream', (c) => {
      c.header('Cache-Control', 'no-cache');
      return c.text('data: hi\n\n');
    });

    const resDefault = await app.request('/api/students');
    expect(resDefault.headers.get('Cache-Control')).toBe('no-store, max-age=0');

    const resCached = await app.request('/api/cached');
    expect(resCached.headers.get('Cache-Control')).toBe('no-store, max-age=0');

    const resAlready = await app.request('/api/already-nostore');
    expect(resAlready.headers.get('Cache-Control')).toBe('private, no-store');

    const resSse = await app.request('/api/stream');
    expect(resSse.headers.get('Cache-Control')).toBe('no-store, no-cache');
  });

  it('allows disabling noStoreApi', async () => {
    const app = new Hono();
    app.use('*', securityHeadersMiddleware({ noStoreApi: false }));
    app.get('/api/public', (c) => c.json({ ok: true }));

    const res = await app.request('/api/public');
    expect(res.headers.get('Cache-Control')).toBeNull();
  });
});

describe('parseAllowedOrigins', () => {
  it('splits by comma, trims whitespace, and strips empty items', () => {
    expect(
      parseAllowedOrigins(' https://app.example.com , , https://admin.example.com  ')
    ).toEqual(['https://app.example.com', 'https://admin.example.com']);
  });

  it('falls back safely when raw is undefined or empty', () => {
    expect(parseAllowedOrigins(undefined)).toEqual(['http://localhost:3000']);
    expect(parseAllowedOrigins('   ,  ')).toEqual(['http://localhost:3000']);
    expect(
      parseAllowedOrigins(undefined, { fallback: ['https://default.example.com'] })
    ).toEqual(['https://default.example.com']);
  });

  it('strips wildcard * when credentials is true and falls back if none remain', () => {
    expect(
      parseAllowedOrigins('*, https://app.example.com', { credentials: true })
    ).toEqual(['https://app.example.com']);

    expect(parseAllowedOrigins('*', { credentials: true })).toEqual([
      'http://localhost:3000',
    ]);
  });

  it('allows wildcard * when credentials is false or omitted', () => {
    expect(parseAllowedOrigins('*')).toEqual(['*']);
    expect(parseAllowedOrigins('*', { credentials: false })).toEqual(['*']);
  });
});
