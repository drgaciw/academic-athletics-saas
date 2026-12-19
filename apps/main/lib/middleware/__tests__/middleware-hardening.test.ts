const mockAuth = jest.fn();
const mockCurrentUser = jest.fn();

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
  currentUser: () => mockCurrentUser(),
}));

import { NextRequest, NextResponse } from 'next/server';
import { addCorsHeaders, handleCorsPreFlight, isOriginAllowed } from '../cors';
import { logRequest } from '../logging';
import { validateAuth } from '../authentication';
import { checkRateLimit, cleanupRateLimitStore } from '../rateLimit';
import { createErrorResponse, handleError } from '../errorHandler';
import { RequestContext, UserRole } from '../../types/services';

describe('Middleware security hardening', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  describe('cors.ts', () => {
    it('allows origins from ALLOWED_ORIGINS env var (split & trimmed) and sets Vary: Origin', () => {
      process.env.ALLOWED_ORIGINS = ' https://portal.school.edu , https://admin.school.edu ';
      const res = NextResponse.json({ ok: true });

      addCorsHeaders(res, 'https://portal.school.edu');

      expect(res.headers.get('access-control-allow-origin')).toBe('https://portal.school.edu');
      expect(res.headers.get('access-control-allow-credentials')).toBe('true');
      expect(res.headers.get('vary')).toContain('Origin');
      expect(isOriginAllowed('https://admin.school.edu')).toBe(true);
    });

    it('NEVER emits Access-Control-Allow-Origin or Access-Control-Allow-Credentials for disallowed origins and still sets Vary: Origin', () => {
      process.env.ALLOWED_ORIGINS = 'https://portal.school.edu';
      const res = NextResponse.json({ ok: true });

      addCorsHeaders(res, 'https://evil.example.com');

      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      expect(res.headers.get('access-control-allow-credentials')).toBeNull();
      expect(res.headers.get('vary')).toContain('Origin');

      const preflight = handleCorsPreFlight('https://evil.example.com');
      expect(preflight.headers.get('access-control-allow-origin')).toBeNull();
      expect(preflight.headers.get('access-control-allow-credentials')).toBeNull();
      expect(preflight.headers.get('vary')).toContain('Origin');
    });
  });

  describe('logging.ts', () => {
    it('logs pathname and redacted query params without raw URL secrets, and redacts expanded sensitive headers', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

      const req = new NextRequest(
        'http://localhost:3000/api/compliance/status?token=secret-tok&api_key=key-123&page=2',
        {
          headers: {
            'svix-signature': 'v1,secret-svix-sig',
            'x-csrf-token': 'secret-csrf-tok',
            'x-clerk-auth-token': 'secret-clerk-tok',
            'x-safe-header': 'safe-val',
          },
        }
      );

      logRequest(req);

      const output = logSpy.mock.calls
        .map((args) => args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
        .join('\n');

      expect(output).toContain('/api/compliance/status');
      expect(output).toContain('page');
      expect(output).toContain('2');
      expect(output).not.toContain('secret-tok');
      expect(output).not.toContain('key-123');
      expect(output).not.toContain('secret-svix-sig');
      expect(output).not.toContain('secret-csrf-tok');
      expect(output).not.toContain('secret-clerk-tok');
      expect(output).toContain('safe-val');
    });

    it('skips logging for /api/health', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const req = new NextRequest('http://localhost:3000/api/health');

      logRequest(req);

      expect(logSpy).not.toHaveBeenCalled();
    });
  });

  describe('authentication.ts', () => {
    it('generates UUID v4 correlation IDs and normalizes legacy STUDENT_ATHLETE role to STUDENT', async () => {
      mockAuth.mockResolvedValue({ userId: 'clerk_123' });
      mockCurrentUser.mockResolvedValue({
        id: 'clerk_123',
        publicMetadata: { role: 'STUDENT_ATHLETE' },
      });

      const req = new NextRequest('http://localhost:3000/api/compliance/status');
      const ctx = await validateAuth(req);

      expect(ctx.role).toBe(UserRole.STUDENT);
      expect(ctx.correlationId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
    });
  });

  describe('rateLimit.ts', () => {
    it('enforces maxEntries cap of 10,000 entries in rateLimitStore', async () => {
      const baseCtx = (i: number): RequestContext => ({
        userId: `cap-user-${i}`,
        clerkId: `clerk-${i}`,
        role: UserRole.STUDENT,
        correlationId: `corr-${i}`,
        timestamp: new Date(),
      });

      // Insert 10,050 distinct user entries
      for (let i = 0; i < 10_050; i++) {
        await checkRateLimit('user', baseCtx(i));
      }

      // The earliest key should have been evicted to stay within 10,000 cap,
      // so calling checkRateLimit again for cap-user-0 resets its count to 1 (not 2)
      const mod = await import('../rateLimit');
      expect(typeof (mod as { getRateLimitStoreSize?: () => number }).getRateLimitStoreSize).toBe(
        'function'
      );
      expect((mod as { getRateLimitStoreSize: () => number }).getRateLimitStoreSize()).toBeLessThanOrEqual(
        10_000
      );
      cleanupRateLimitStore();
    });

    it('calls .unref() on the production cleanup interval timer', () => {
      const unrefMock = jest.fn();
      const setIntervalSpy = jest
        .spyOn(global, 'setInterval')
        .mockReturnValue({ unref: unrefMock } as unknown as ReturnType<typeof setInterval>);

      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      jest.isolateModules(() => {
        jest.requireActual('../rateLimit');
      });

      expect(setIntervalSpy).toHaveBeenCalled();
      expect(unrefMock).toHaveBeenCalled();
    });
  });

  describe('errorHandler.ts', () => {
    it('sets Cache-Control: no-store on error responses', () => {
      const res = createErrorResponse(new Error('boom'), 500, 'req-1');
      expect(res.headers.get('cache-control')).toBe('no-store');

      const handled = handleError(new Error('boom'));
      expect(handled.headers.get('cache-control')).toBe('no-store');
    });
  });
});
