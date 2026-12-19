const mockValidateAuth = jest.fn();
const mockAuth = jest.fn();

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

jest.mock('@/lib/services', () => ({
  getServiceUrl: () => 'http://compliance.test',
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
  logError: jest.fn(),
}));

jest.mock('@/lib/middleware/rateLimit', () => {
  class RateLimitError extends Error {
    constructor(
      message: string,
      public retryAfter: number = 60,
      public limit: number = 50,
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
import { GET, POST, PUT, PATCH, DELETE } from '../route';
import { UserRole } from '@/lib/types/services';

describe('Compliance BFF route RBAC & traversal protection', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuth.mockResolvedValue({ getToken: jest.fn().mockResolvedValue('clerk-jwt') });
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

  it.each([
    ['POST', POST],
    ['PUT', PUT],
    ['PATCH', PATCH],
    ['DELETE', DELETE],
  ])('blocks STUDENT role on %s with 403', async (method, handler) => {
    mockValidateAuth.mockResolvedValue({
      userId: 'stu-1',
      clerkId: 'clerk-stu-1',
      role: UserRole.STUDENT,
      correlationId: 'corr-1',
      timestamp: new Date(),
    });

    const req = new NextRequest('http://localhost/api/compliance/violations', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'DELETE' ? undefined : JSON.stringify({ status: 'RESOLVED' }),
    });

    const res = await handler(req, {
      params: Promise.resolve({ path: ['violations'] }),
    });

    expect(res.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('allows STUDENT role on GET', async () => {
    mockValidateAuth.mockResolvedValue({
      userId: 'stu-1',
      clerkId: 'clerk-stu-1',
      role: UserRole.STUDENT,
      correlationId: 'corr-1',
      timestamp: new Date(),
    });

    const req = new NextRequest('http://localhost/api/compliance/status/stu-1');
    const res = await GET(req, {
      params: Promise.resolve({ path: ['status', 'stu-1'] }),
    });

    expect(res.status).toBe(200);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([UserRole.COMPLIANCE, UserRole.ADMIN, UserRole.STAFF, UserRole.ADVISOR])(
    'allows %s role on POST writes',
    async (role) => {
      mockValidateAuth.mockResolvedValue({
        userId: 'staff-1',
        clerkId: 'clerk-staff-1',
        role,
        correlationId: 'corr-1',
        timestamp: new Date(),
      });

      const req = new NextRequest('http://localhost/api/compliance/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: 'stu-1' }),
      });

      const res = await POST(req, {
        params: Promise.resolve({ path: ['check'] }),
      });

      expect(res.status).toBe(200);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    }
  );

  it('rejects path traversal segments with 400', async () => {
    mockValidateAuth.mockResolvedValue({
      userId: 'admin-1',
      clerkId: 'clerk-admin-1',
      role: UserRole.ADMIN,
      correlationId: 'corr-1',
      timestamp: new Date(),
    });

    const req = new NextRequest('http://localhost/api/compliance/../admin');
    const res = await GET(req, {
      params: Promise.resolve({ path: ['..', 'admin'] }),
    });

    expect(res.status).toBe(400);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
