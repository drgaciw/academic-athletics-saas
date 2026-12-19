import { Hono } from 'hono';
import { cors, prodCors } from '../middleware/cors';

describe('cors middleware', () => {
  it('never reflects arbitrary Origin when origin is "*" and credentials is false', async () => {
    const app = new Hono();
    app.use('*', cors({ origin: '*', credentials: false }));
    app.get('/data', (c) => c.json({ ok: true }));

    const res = await app.request('/data', {
      headers: { Origin: 'https://evil.attacker.com' },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();

    const preflight = await app.request('/data', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.attacker.com' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(preflight.headers.get('Access-Control-Allow-Credentials')).toBeNull();
  });

  it('omits Access-Control-Allow-Origin and Credentials when origin is "*" and credentials is true', async () => {
    const app = new Hono();
    app.use('*', cors({ origin: '*', credentials: true }));
    app.get('/secret', (c) => c.json({ secret: true }));

    const res = await app.request('/secret', {
      headers: { Origin: 'https://evil.attacker.com' },
    });

    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();

    const preflight = await app.request('/secret', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.attacker.com' },
    });
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(preflight.headers.get('Access-Control-Allow-Credentials')).toBeNull();
  });

  it('never emits Access-Control-Allow-Credentials when origin is disallowed', async () => {
    const app = new Hono();
    app.use('*', prodCors(['https://trusted.example.com']));
    app.get('/secret', (c) => c.json({ ok: true }));

    const res = await app.request('/secret', {
      headers: { Origin: 'https://evil.example.com' },
    });

    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    expect(res.headers.get('Vary')).toContain('Origin');

    const preflight = await app.request('/secret', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(preflight.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    expect(preflight.headers.get('Vary')).toContain('Origin');
  });

  it('allows matching dynamic origin with credentials and sets Vary: Origin', async () => {
    const app = new Hono();
    app.use('*', prodCors(['https://trusted.example.com', 'https://admin.example.com']));
    app.get('/secret', (c) => c.json({ ok: true }));

    const res = await app.request('/secret', {
      headers: { Origin: 'https://trusted.example.com' },
    });

    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://trusted.example.com');
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(res.headers.get('Vary')).toContain('Origin');
  });

  it('does not reflect wildcard inside an array when credentials is true', async () => {
    const app = new Hono();
    app.use('*', cors({ origin: ['*'], credentials: true }));
    app.get('/secret', (c) => c.json({ ok: true }));

    const res = await app.request('/secret', {
      headers: { Origin: 'https://evil.example.com' },
    });

    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();
  });

  it('sets Vary: Origin when origin is a validator function', async () => {
    const app = new Hono();
    app.use('*', cors({ origin: (o) => o.endsWith('.example.com'), credentials: true }));
    app.get('/data', (c) => c.json({ ok: true }));

    const res = await app.request('/data', {
      headers: { Origin: 'https://sub.example.com' },
    });

    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://sub.example.com');
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(res.headers.get('Vary')).toContain('Origin');
  });
});
