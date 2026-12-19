/**
 * AI Service API Gateway
 * Forwards requests to AI Service with subpath RBAC, PRD v2.2 student buffering, and streaming support
 */

import { auth } from '@clerk/nextjs/server';
import { NextRequest, NextResponse } from 'next/server';
import {
  buildUpstreamUrl,
  createRouteHandler,
  sanitizeProxySegments,
} from '@/lib/api/routeHandler';
import { getServiceUrl } from '@/lib/services';
import { logServiceCall } from '@/lib/middleware/logging';
import { RequestContext, UserRole } from '@/lib/types/services';

const serviceUrl = getServiceUrl('ai');
const AI_PROXY_TIMEOUT_MS = 60_000;

const ADMIN_STAFF_SUBPATHS = [
  '/embeddings',
  '/error-diagnostics',
  '/audit',
  '/agent/admin',
  '/agent/workflows',
] as const;

const PRIVILEGED_AI_SUBPATHS = ['/predict', '/compliance'] as const;

const STUDENT_ALLOWED_SUBPATHS = [
  '/chat',
  '/advising',
  '/feedback',
  '/knowledge',
] as const;

const ADMIN_STAFF_ROLES: readonly UserRole[] = [UserRole.ADMIN, UserRole.STAFF];
const PRIVILEGED_AI_ROLES: readonly UserRole[] = [
  UserRole.ADMIN,
  UserRole.STAFF,
  UserRole.COMPLIANCE,
  UserRole.ADVISOR,
];

function matchesSubpath(subpath: string, prefix: string): boolean {
  return subpath === prefix || subpath.startsWith(`${prefix}/`);
}

function isAuthorizedForAiSubpath(
  subpath: string,
  context: RequestContext | null
): boolean {
  if (!context) {
    return false;
  }

  if (ADMIN_STAFF_SUBPATHS.some((prefix) => matchesSubpath(subpath, prefix))) {
    return ADMIN_STAFF_ROLES.includes(context.role);
  }

  if (PRIVILEGED_AI_SUBPATHS.some((prefix) => matchesSubpath(subpath, prefix))) {
    return PRIVILEGED_AI_ROLES.includes(context.role);
  }

  if (context.role === UserRole.STUDENT) {
    return STUDENT_ALLOWED_SUBPATHS.some((prefix) =>
      matchesSubpath(subpath, prefix)
    );
  }

  return true;
}

/**
 * Forward with RBAC, path sanitization, timeout, and streaming support
 */
async function forwardAiRequest(
  params: any,
  request: NextRequest,
  context: RequestContext | null
): Promise<NextResponse> {
  const correlationId = context?.correlationId || 'unknown';
  const rawSegments = Array.isArray(params?.path)
    ? params.path
    : typeof params?.path === 'string' && params.path.length > 0
      ? [params.path]
      : [];

  let subpath: string;
  let targetUrl: string;
  try {
    const safeRelative = sanitizeProxySegments(rawSegments);
    subpath = `/${safeRelative}`;
    targetUrl = buildUpstreamUrl(
      serviceUrl,
      '/api/ai',
      rawSegments,
      request.nextUrl.search
    );
  } catch {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid AI service path',
        },
      },
      {
        status: 400,
        headers: {
          'Cache-Control': 'no-store',
          'X-Request-Id': correlationId,
        },
      }
    );
  }

  if (!isAuthorizedForAiSubpath(subpath, context)) {
    return NextResponse.json(
      {
        error: {
          code: 'FORBIDDEN',
          message: 'Insufficient permissions for this AI endpoint',
        },
      },
      {
        status: 403,
        headers: {
          'Cache-Control': 'no-store',
          'X-Request-Id': correlationId,
        },
      }
    );
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const isStudent = context?.role === UserRole.STUDENT;
  let forwardBody: string | undefined;
  let isStreaming = false;

  if (hasBody) {
    const rawText = await request.text();
    if (rawText.length > 0) {
      try {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if (isStudent) {
            // PRD v2.2: buffer student responses so eligibilityResponseGuard runs before output
            parsed.stream = false;
            isStreaming = false;
          } else {
            isStreaming =
              parsed.stream === true ||
              (parsed.stream !== false && matchesSubpath(subpath, '/chat'));
          }
          forwardBody = JSON.stringify(parsed);
        } else {
          forwardBody = rawText;
        }
      } catch {
        forwardBody = rawText;
      }
    } else if (isStudent && matchesSubpath(subpath, '/chat')) {
      forwardBody = JSON.stringify({ stream: false });
    }
  }

  logServiceCall('ai', `/api/ai${subpath}`, request.method, context || undefined);

  // Prepare headers
  const headers: Record<string, string> = {};
  if (hasBody) {
    headers['Content-Type'] =
      request.headers.get('content-type') || 'application/json';
  }

  if (context) {
    headers['X-Correlation-Id'] = context.correlationId;
    headers['X-User-Id'] = context.userId;
    headers['X-User-Role'] = context.role;
  }

  // Prefer Clerk session token over raw client Authorization header
  let authorization: string | null = null;
  if (context) {
    const clerkAuth = await auth();
    const token = await clerkAuth.getToken();
    if (token) {
      authorization = `Bearer ${token}`;
    }
  }
  if (!authorization) {
    const incomingAuth = request.headers.get('authorization');
    if (incomingAuth) {
      authorization = incomingAuth;
    }
  }
  if (authorization) {
    headers['Authorization'] = authorization;
  }

  // Make request with timeout and manual redirects
  let response: Response;
  try {
    response = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: forwardBody,
      signal: AbortSignal.timeout(AI_PROXY_TIMEOUT_MS),
      redirect: 'manual',
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    return NextResponse.json(
      {
        error: {
          code: isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNAVAILABLE',
          message: isTimeout
            ? 'AI service request timed out'
            : 'AI service is currently unavailable',
        },
      },
      {
        status: isTimeout ? 504 : 502,
        headers: {
          'Cache-Control': 'no-store',
          'X-Request-Id': correlationId,
        },
      }
    );
  }

  if (response.status === 204 || response.status === 304) {
    return new NextResponse(null, {
      status: response.status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Request-Id': correlationId,
      },
    });
  }

  // Handle streaming responses (never for STUDENT role)
  if (isStreaming && !isStudent && response.ok && response.body) {
    return new NextResponse(response.body, {
      status: response.status,
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store, no-cache',
        Connection: 'keep-alive',
        'X-Request-Id': correlationId,
      },
    });
  }

  // Handle regular JSON responses safely
  try {
    const data = await response.json();
    return NextResponse.json(data, {
      status: response.status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Request-Id': correlationId,
      },
    });
  } catch {
    return NextResponse.json(
      {
        error: {
          code: 'UPSTREAM_INVALID_JSON',
          message: 'AI service returned invalid JSON',
        },
      },
      {
        status: 502,
        headers: {
          'Cache-Control': 'no-store',
          'X-Request-Id': correlationId,
        },
      }
    );
  }
}

// GET /api/ai/*
export const GET = createRouteHandler(
  async (request, context, params) => forwardAiRequest(params, request, context),
  { serviceName: 'ai' }
);

// POST /api/ai/*
export const POST = createRouteHandler(
  async (request, context, params) => forwardAiRequest(params, request, context),
  { serviceName: 'ai' }
);

// PUT /api/ai/*
export const PUT = createRouteHandler(
  async (request, context, params) => forwardAiRequest(params, request, context),
  { serviceName: 'ai' }
);

// PATCH /api/ai/*
export const PATCH = createRouteHandler(
  async (request, context, params) => forwardAiRequest(params, request, context),
  { serviceName: 'ai' }
);

// DELETE /api/ai/*
export const DELETE = createRouteHandler(
  async (request, context, params) => forwardAiRequest(params, request, context),
  { serviceName: 'ai' }
);

// OPTIONS (CORS preflight)
export async function OPTIONS(request: NextRequest) {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
