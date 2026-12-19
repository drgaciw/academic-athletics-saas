const mockValidateAuth = jest.fn();
const mockAuth = jest.fn();

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

jest.mock('@/lib/services', () => ({
  getServiceUrl: () => 'http://ai.test',
}));

jest.mock('@/lib/middleware/authentication', () => {
  class AuthenticationError extends Error {
    constructor(message: string, public statusCode: number = 401) {
      super(message);
      this.name = 'AuthenticationError';
    }
  }
  return {
    AuthenticationError,
    validateAuth: () => mockValidateAuth(),
  };
});

jest.mock('@/lib/middleware/logging', () => ({
  createTimer: () => () => 0,
  logRequest: jest.fn(),
  logResponse: jest.fn(),
  logServiceCall: jest.fn(),
  logError: jest.fn(),
}));

jest.mock('@/lib/middleware/rateLimit', () => {
  class RateLimitError extends Error {
    constructor(
      message: string,
      public retryAfter: number = 60,
      public limit: number = 20,
      public remaining: number = 0
    ) {
      super(message);
      this.name = 'RateLimitError';
    }
  }
  return {
    RateLimitError,
    checkRateLimit: jest.fn(),
    addRateLimitHeaders: jest.fn(),
  };
});

jest.mock('@/lib/middleware/cors', () => ({
  addCorsHeaders: jest.fn(),
  handleCorsPreFlight: () => new Response(null, { status: 204 }),
}));

import { NextRequest } from 'next/server';
import { GET, POST, DELETE } from '../route';

describe('AI BFF route', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuth.mockResolvedValue({ getToken: jest.fn().mockResolvedValue('clerk-ai-token') });
    mockValidateAuth.mockResolvedValue({
      userId: 'student-1',
      clerkId: 'clerk-student-1',
      role: 'STUDENT',
      correlationId: 'corr-1',
      timestamp: new Date('2026-01-01T00:00:00.000Z'),
    });
    global.fetch = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ reply: 'Check with compliance.' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('forwards to the AI service mount path, preserves query params, and forces stream: false for STUDENT', async () => {
    const request = new NextRequest('http://localhost/api/ai/chat?source=student', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer spoofed-client-token',
      },
      body: JSON.stringify({ message: 'Can I play?', stream: true }),
    });

    const response = await POST(request, {
      params: Promise.resolve({ path: ['chat'] }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(global.fetch).toHaveBeenCalledWith(
      'http://ai.test/api/ai/chat?source=student',
      expect.objectContaining({
        method: 'POST',
        redirect: 'manual',
        signal: expect.any(AbortSignal),
        body: JSON.stringify({ message: 'Can I play?', stream: false }),
        headers: expect.objectContaining({
          Authorization: 'Bearer clerk-ai-token',
          'X-User-Id': 'student-1',
          'X-User-Role': 'STUDENT',
        }),
      })
    );
  });

  it('does NOT parse JSON or attach a body on GET requests', async () => {
    const request = new NextRequest('http://localhost/api/ai/chat/history?limit=5', {
      method: 'GET',
    });

    const response = await GET(request, {
      params: Promise.resolve({ path: ['chat', 'history'] }),
    });

    expect(response.status).toBe(200);
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
  });

  it('rejects path traversal segments with 400 without calling fetch', async () => {
    const request = new NextRequest('http://localhost/api/ai/../admin', {
      method: 'GET',
    });

    const response = await GET(request, {
      params: Promise.resolve({ path: ['..', 'admin'] }),
    });

    expect(response.status).toBe(400);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['embeddings', ['embeddings', 'reindex']],
    ['error-diagnostics', ['error-diagnostics', 'recent']],
    ['audit', ['audit', 'logs']],
    ['agent/admin', ['agent', 'admin']],
    ['agent/workflows', ['agent', 'workflows']],
  ])('blocks non-ADMIN/STAFF roles from /%s with 403', async (_label, pathSegments) => {
    mockValidateAuth.mockResolvedValue({
      userId: 'advisor-1',
      clerkId: 'clerk-advisor-1',
      role: 'ADVISOR',
      correlationId: 'corr-1',
      timestamp: new Date(),
    });

    const request = new NextRequest(`http://localhost/api/ai/${pathSegments.join('/')}`, {
      method: 'GET',
    });

    const response = await GET(request, {
      params: Promise.resolve({ path: pathSegments }),
    });

    expect(response.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['predict', ['predict', 'gpa']],
    ['compliance', ['compliance', 'analyze']],
  ])('blocks STUDENT and COACH from /%s with 403 while allowing ADVISOR', async (_label, pathSegments) => {
    mockValidateAuth.mockResolvedValue({
      userId: 'coach-1',
      clerkId: 'clerk-coach-1',
      role: 'COACH',
      correlationId: 'corr-1',
      timestamp: new Date(),
    });

    const blockedReq = new NextRequest(`http://localhost/api/ai/${pathSegments.join('/')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId: 'stu-1' }),
    });

    const blockedRes = await POST(blockedReq, {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(blockedRes.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();

    mockValidateAuth.mockResolvedValue({
      userId: 'advisor-1',
      clerkId: 'clerk-advisor-1',
      role: 'ADVISOR',
      correlationId: 'corr-1',
      timestamp: new Date(),
    });

    const allowedReq = new NextRequest(`http://localhost/api/ai/${pathSegments.join('/')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId: 'stu-1' }),
    });
    const allowedRes = await POST(allowedReq, {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(allowedRes.status).toBe(200);
  });

  it('blocks STUDENT from non-student subpaths like /agent/run with 403', async () => {
    const request = new NextRequest('http://localhost/api/ai/agent/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'run tool' }),
    });

    const response = await POST(request, {
      params: Promise.resolve({ path: ['agent', 'run'] }),
    });

    expect(response.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('sets Cache-Control: no-store, no-cache on SSE streams for non-student roles', async () => {
    mockValidateAuth.mockResolvedValue({
      userId: 'advisor-1',
      clerkId: 'clerk-advisor-1',
      role: 'ADVISOR',
      correlationId: 'corr-1',
      timestamp: new Date(),
    });
    global.fetch = jest.fn().mockResolvedValue(
      new Response('data: {"type":"done"}\n\n', {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    );

    const request = new NextRequest('http://localhost/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Summarize rules', stream: true }),
    });

    const response = await POST(request, {
      params: Promise.resolve({ path: ['chat'] }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect(response.headers.get('cache-control')).toBe('no-store, no-cache');
  });

  it('handles 204 responses cleanly and maps fetch timeouts to 504 and network errors to 502', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(null, { status: 204 }));
    const delReq = new NextRequest('http://localhost/api/ai/chat/conv-1', { method: 'DELETE' });
    const delRes = await DELETE(delReq, {
      params: Promise.resolve({ path: ['chat', 'conv-1'] }),
    });
    expect(delRes.status).toBe(204);
    expect(delRes.headers.get('cache-control')).toBe('no-store');

    const timeoutErr = new Error('timed out');
    timeoutErr.name = 'TimeoutError';
    (global.fetch as jest.Mock).mockRejectedValueOnce(timeoutErr);
    const timeoutReq = new NextRequest('http://localhost/api/ai/chat/history');
    const timeoutRes = await GET(timeoutReq, {
      params: Promise.resolve({ path: ['chat', 'history'] }),
    });
    expect(timeoutRes.status).toBe(504);
    expect(timeoutRes.headers.get('cache-control')).toBe('no-store');

    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const netReq = new NextRequest('http://localhost/api/ai/chat/history');
    const netRes = await GET(netReq, {
      params: Promise.resolve({ path: ['chat', 'history'] }),
    });
    expect(netRes.status).toBe(502);
    expect(netRes.headers.get('cache-control')).toBe('no-store');
  });
});
