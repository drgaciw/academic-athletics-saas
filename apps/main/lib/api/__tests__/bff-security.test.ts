const mockAuth = jest.fn();

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import { NextRequest } from 'next/server';
import * as routeHandler from '../routeHandler';
import { RequestContext, UserRole } from '../../types/services';

describe('BFF routeHandler security hardening', () => {
  const originalFetch = global.fetch;
  const mockContext: RequestContext = {
    userId: 'user-1',
    clerkId: 'clerk-1',
    role: UserRole.COMPLIANCE,
    correlationId: 'corr-1',
    timestamp: new Date('2026-01-01T00:00:00.000Z'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuth.mockResolvedValue({ getToken: jest.fn().mockResolvedValue('clerk-session-jwt') });
    global.fetch = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('sanitizeProxySegments & buildUpstreamUrl', () => {
    it.each([
      ['undefined', undefined],
      ['empty array', []],
      ['empty segment', ['status', '']],
      ['dot segment', ['.']],
      ['dotdot segment', ['..', 'admin']],
      ['slash inside segment', ['foo/bar']],
      ['backslash inside segment', ['foo\\bar']],
      ['query char', ['foo?bar=1']],
      ['hash char', ['foo#bar']],
      ['at char', ['user@evil.com']],
      ['colon char', ['http:evil']],
      ['percent char', ['%2e%2e']],
      ['whitespace', ['foo bar']],
      ['control char', ['foo\r\nbar']],
    ])('rejects invalid segments: %s', (_label, segments) => {
      const fn = (routeHandler as Record<string, unknown>).sanitizeProxySegments as (
        s: string[] | undefined
      ) => string;
      expect(typeof fn).toBe('function');
      expect(() => fn(segments as string[] | undefined)).toThrow();
    });

    it('builds same-origin upstream URLs with encoded valid segments and query string', () => {
      const buildFn = (routeHandler as Record<string, unknown>).buildUpstreamUrl as (
        serviceUrl: string,
        prefix: string,
        segments: string[],
        search?: string
      ) => string;
      expect(typeof buildFn).toBe('function');
      expect(
        buildFn('http://compliance.test', '/api/compliance', ['status', 'stu_1.2-a'], '?limit=10')
      ).toBe('http://compliance.test/api/compliance/status/stu_1.2-a?limit=10');
    });
  });

  describe('forwardRequest', () => {
    it('prefers Clerk session token over spoofed client Authorization header', async () => {
      const req = new NextRequest('http://localhost/api/compliance/status/stu-1', {
        headers: { Authorization: 'Bearer attacker-spoofed-token' },
      });

      const res = await routeHandler.forwardRequest(
        'http://compliance.test',
        '/api/compliance/status/stu-1',
        req,
        mockContext
      );

      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(global.fetch).toHaveBeenCalledWith(
        'http://compliance.test/api/compliance/status/stu-1',
        expect.objectContaining({
          redirect: 'manual',
          signal: expect.any(AbortSignal),
          headers: expect.objectContaining({
            Authorization: 'Bearer clerk-session-jwt',
          }),
        })
      );
    });

    it('preserves falsy JSON body values like false and 0 on POST', async () => {
      const req = new NextRequest('http://localhost/api/compliance/flag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(false),
      });

      await routeHandler.forwardRequest(
        'http://compliance.test',
        '/api/compliance/flag',
        req,
        mockContext
      );

      expect(global.fetch).toHaveBeenCalledWith(
        'http://compliance.test/api/compliance/flag',
        expect.objectContaining({
          method: 'POST',
          body: 'false',
        })
      );
    });

    it('maps fetch TimeoutError to 504 with Cache-Control: no-store', async () => {
      const err = new Error('Timed out');
      err.name = 'TimeoutError';
      (global.fetch as jest.Mock).mockRejectedValueOnce(err);

      const req = new NextRequest('http://localhost/api/compliance/status/stu-1');
      const res = await routeHandler.forwardRequest(
        'http://compliance.test',
        '/api/compliance/status/stu-1',
        req,
        mockContext
      );

      expect(res.status).toBe(504);
      expect(res.headers.get('cache-control')).toBe('no-store');
    });

    it('maps upstream network failure and invalid JSON to 502 with Cache-Control: no-store', async () => {
      (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('ECONNREFUSED'));
      const req1 = new NextRequest('http://localhost/api/compliance/status/stu-1');
      const res1 = await routeHandler.forwardRequest(
        'http://compliance.test',
        '/api/compliance/status/stu-1',
        req1,
        mockContext
      );
      expect(res1.status).toBe(502);
      expect(res1.headers.get('cache-control')).toBe('no-store');

      (global.fetch as jest.Mock).mockResolvedValueOnce(
        new Response('not-json', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      const req2 = new NextRequest('http://localhost/api/compliance/status/stu-1');
      const res2 = await routeHandler.forwardRequest(
        'http://compliance.test',
        '/api/compliance/status/stu-1',
        req2,
        mockContext
      );
      expect(res2.status).toBe(502);
      expect(res2.headers.get('cache-control')).toBe('no-store');
    });

    it('sets Cache-Control: no-store on 204 responses', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(null, { status: 204 }));
      const req = new NextRequest('http://localhost/api/compliance/ack', { method: 'DELETE' });
      const res = await routeHandler.forwardRequest(
        'http://compliance.test',
        '/api/compliance/ack',
        req,
        mockContext
      );
      expect(res.status).toBe(204);
      expect(res.headers.get('cache-control')).toBe('no-store');
    });
  });
});
