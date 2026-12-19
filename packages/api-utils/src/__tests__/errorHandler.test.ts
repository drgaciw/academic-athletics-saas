import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { createErrorHandler } from '../middleware/errorHandler';
import { formatErrorResponse, getStatusCode, ServerError } from '../utils/errors';
import { validateRequest } from '../utils/validation';

describe('errorHandler, errors, and validateRequest', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('handles Hono HTTPException(400) for malformed JSON without stack trace', async () => {
    const app = new Hono();
    app.onError(createErrorHandler());
    app.post('/items', () => {
      throw new HTTPException(400, { message: 'Malformed JSON in request body' });
    });

    const res = await app.request('/items', { method: 'POST' });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { success: boolean; error: Record<string, unknown> };
    expect(body.success).toBe(false);
    expect(['INVALID_JSON', 'BAD_REQUEST']).toContain(body.error.code);
    expect(body.error.message).toBe('Malformed JSON in request body');
    expect(body.error.stack).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('at ');
  });

  it('handles duck-typed HTTPException across module boundaries', async () => {
    const err = Object.assign(new Error('Forbidden resource'), {
      name: 'HTTPException',
      status: 403,
    });
    expect(getStatusCode(err)).toBe(403);
    const formatted = formatErrorResponse(err);
    expect(formatted.error.code).toBe('AUTH_FORBIDDEN');
    expect((formatted.error as Record<string, unknown>).stack).toBeUndefined();
  });

  it('handles SyntaxError from c.req.json() as 400 INVALID_JSON', async () => {
    const app = new Hono();
    app.onError(createErrorHandler());
    app.post('/parse', async (c) => {
      await c.req.json();
      return c.json({ ok: true });
    });

    const res = await app.request('/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { success: boolean; error: Record<string, unknown> };
    expect(body.error.code).toBe('INVALID_JSON');
    expect(body.error.message).toBe('Malformed JSON in request body');
    expect(body.error.stack).toBeUndefined();
  });

  it('handles raw ZodError thrown inside a route handler as 400 VALIDATION_FAILED', async () => {
    const schema = z.object({ name: z.string().min(2) });
    const app = new Hono();
    app.onError(createErrorHandler());
    app.post('/users', async (c) => {
      const data = await c.req.json();
      schema.parse(data);
      return c.json({ ok: true });
    });

    const res = await app.request('/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '' }),
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { success: boolean; error: Record<string, unknown> };
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(Array.isArray(body.error.details)).toBe(true);
    expect(body.error.stack).toBeUndefined();
  });

  it('sanitizes non-operational 500 errors in production and never exposes stack', async () => {
    process.env.NODE_ENV = 'production';
    const app = new Hono();
    app.onError(createErrorHandler());
    app.get('/crash', () => {
      throw new Error('SELECT * FROM secrets WHERE password = 123 failed');
    });
    app.get('/server-err', () => {
      throw new ServerError('Internal DB connection string postgres://user:pass@host');
    });

    const res1 = await app.request('/crash');
    expect(res1.status).toBe(500);
    const body1 = (await res1.json()) as { error: Record<string, unknown> };
    expect(body1.error.message).toBe('An unexpected error occurred');
    expect(body1.error.stack).toBeUndefined();

    const res2 = await app.request('/server-err');
    expect(res2.status).toBe(500);
    const body2 = (await res2.json()) as { error: Record<string, unknown> };
    expect(body2.error.message).toBe('An unexpected error occurred');
    expect(body2.error.stack).toBeUndefined();
  });

  it('validateRequest throws 400 ValidationError on malformed JSON instead of swallowing as {}', async () => {
    const schema = z.object({ optionalField: z.string().optional() });
    const app = new Hono();
    app.onError(createErrorHandler());
    app.post('/optional', validateRequest(schema, 'json'), (c) => c.json({ ok: true }));

    const res = await app.request('/optional', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-valid-json',
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: Record<string, unknown> };
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.message).toBe('Malformed JSON in request body');
  });
});
