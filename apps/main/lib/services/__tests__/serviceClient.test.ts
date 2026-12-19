import { ServiceClient } from '../serviceClient';
import { ServiceError } from '../../middleware/errorHandler';
import { RequestContext, UserRole } from '../../types/services/common';

describe('ServiceClient security & resilience hardening', () => {
  const originalFetch = global.fetch;
  const mockContext: RequestContext = {
    userId: 'trusted-user-1',
    clerkId: 'clerk-1',
    role: UserRole.STUDENT,
    correlationId: 'trusted-corr-1',
    timestamp: new Date(),
  };

  let client: ServiceClient;

  beforeEach(() => {
    jest.clearAllMocks();
    client = new ServiceClient('test-service', {
      baseUrl: 'http://service.internal:3003',
      timeout: 500,
      retries: 2,
      retryDelay: 1,
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('blocks cross-origin SSRF endpoints without calling fetch', async () => {
    global.fetch = jest.fn();

    await expect(
      client.get('https://evil.example.com/steal', mockContext)
    ).rejects.toThrow(ServiceError);

    await expect(
      client.get('//evil.example.com/steal', mockContext)
    ).rejects.toThrow(ServiceError);

    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('normalizes headers via Headers and prevents case-spoofed context header overrides', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await client.request(
      '/status',
      {
        method: 'GET',
        headers: {
          'x-user-id': 'spoofed-admin',
          'x-user-role': 'ADMIN',
          'x-correlation-id': 'spoofed-corr',
          'x-service-name': 'spoofed-svc',
          'X-Custom': 'kept',
        },
      },
      mockContext
    );

    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.redirect).toBe('manual');
    const sentHeaders = new Headers(init.headers);
    expect(sentHeaders.get('x-user-id')).toBe('trusted-user-1');
    expect(sentHeaders.get('x-user-role')).toBe('STUDENT');
    expect(sentHeaders.get('x-correlation-id')).toBe('trusted-corr-1');
    expect(sentHeaders.get('x-service-name')).toBe('test-service');
    expect(sentHeaders.get('x-custom')).toBe('kept');
  });

  it('clears timeout timer in finally even when fetch rejects', async () => {
    const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
    global.fetch = jest.fn().mockRejectedValue(new Error('network down'));

    await expect(
      client.request('/fail', { method: 'GET', retries: 0 }, mockContext)
    ).rejects.toThrow(ServiceError);

    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it('maps AbortError/TimeoutError to ServiceError with status 504', async () => {
    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    global.fetch = jest.fn().mockRejectedValue(abortErr);

    await expect(client.get('/slow', mockContext)).rejects.toMatchObject({
      statusCode: 504,
    });
  });

  it('retries idempotent GET on 5xx but does NOT retry non-idempotent POST on 5xx', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(new Response('err', { status: 503, statusText: 'Unavailable' }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const getRes = await client.get('/retry-me', mockContext);
    expect(getRes).toEqual({ ok: true });
    expect(global.fetch).toHaveBeenCalledTimes(2);

    (global.fetch as jest.Mock).mockReset();
    (global.fetch as jest.Mock).mockResolvedValue(
      new Response('err', { status: 503, statusText: 'Unavailable' })
    );

    await expect(client.post('/create', { a: 1 }, mockContext)).rejects.toThrow(ServiceError);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
