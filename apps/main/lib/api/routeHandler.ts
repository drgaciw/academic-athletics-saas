/**
 * API Route Handler Utility
 * Wraps route handlers with middleware (auth, logging, rate limiting, error handling)
 */

import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import {
  AuthenticationError,
  validateAuth,
  validateOptionalAuth,
} from '../middleware/authentication';
import { logRequest, logResponse, createTimer } from '../middleware/logging';
import { checkRateLimit, addRateLimitHeaders } from '../middleware/rateLimit';
import { handleError, ValidationError } from '../middleware/errorHandler';
import { addCorsHeaders, handleCorsPreFlight } from '../middleware/cors';
import { RequestContext, UserRole } from '../types/services';

const SAFE_SEGMENT_PATTERN = /^[A-Za-z0-9._-]+$/;
const DEFAULT_PROXY_TIMEOUT_MS = 30_000;

export interface RouteHandlerConfig {
  requireAuth?: boolean;
  serviceName: string;
  skipRateLimit?: boolean;
}

/**
 * Validates and encodes dynamic proxy path segments to prevent path traversal and SSRF.
 */
export function sanitizeProxySegments(segments: string[] | undefined): string {
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new ValidationError('Invalid proxy path: at least one path segment is required');
  }

  const encoded: string[] = [];
  for (const segment of segments) {
    if (
      typeof segment !== 'string' ||
      segment.length === 0 ||
      segment === '.' ||
      segment === '..' ||
      !SAFE_SEGMENT_PATTERN.test(segment)
    ) {
      throw new ValidationError('Invalid proxy path segment');
    }
    encoded.push(encodeURIComponent(segment));
  }

  return encoded.join('/');
}

/**
 * Builds and verifies a same-origin upstream URL confined to the given prefix.
 */
export function buildUpstreamUrl(
  serviceUrl: string,
  prefix: string,
  segments: string[],
  search?: string
): string {
  const normalizedPrefix = prefix.startsWith('/')
    ? prefix.replace(/\/+$/, '')
    : `/${prefix.replace(/\/+$/, '')}`;
  const safeRelative = sanitizeProxySegments(segments);

  let base: URL;
  let target: URL;
  try {
    base = new URL(serviceUrl);
    target = new URL(`${normalizedPrefix}/${safeRelative}`, base);
    if (search) {
      target.search = search.startsWith('?') ? search : `?${search}`;
    }
  } catch {
    throw new ValidationError('Invalid upstream proxy URL');
  }

  if (
    target.origin !== base.origin ||
    (target.pathname !== normalizedPrefix &&
      !target.pathname.startsWith(`${normalizedPrefix}/`))
  ) {
    throw new ValidationError('Upstream URL failed origin or prefix verification');
  }

  return target.toString();
}

/**
 * Creates a wrapped route handler with all middleware
 */
export function createRouteHandler(
  handler: (
    request: NextRequest,
    context: RequestContext | null,
    params: any
  ) => Promise<NextResponse>,
  config: RouteHandlerConfig
) {
  return async (
    request: NextRequest,
    { params }: { params: any }
  ): Promise<NextResponse> => {
    const timer = createTimer();
    const origin = request.headers.get('origin') || undefined;
    let context: RequestContext | null = null;

    try {
      // Handle CORS preflight
      if (request.method === 'OPTIONS') {
        return handleCorsPreFlight(origin);
      }

      // Validate authentication
      if (config.requireAuth !== false) {
        context = await validateAuth(request);
      } else {
        context = await validateOptionalAuth(request);
      }

      // Log request
      logRequest(request, context || undefined);

      // Check rate limit
      if (!config.skipRateLimit && context) {
        await checkRateLimit(config.serviceName, context);
      }

      // Next 16 provides dynamic route params asynchronously.
      const resolvedParams = await params;

      // Call handler
      const response = await handler(request, context, resolvedParams);

      // Add CORS headers
      addCorsHeaders(response, origin);

      // Add rate limit headers
      if (context) {
        addRateLimitHeaders(response.headers, config.serviceName, context);
      }

      // Add correlation ID
      if (context) {
        response.headers.set('X-Request-Id', context.correlationId);
      }

      // Log response
      const duration = timer();
      logResponse(response.status, duration, context || undefined);

      return response;
    } catch (error) {
      const response = handleError(error as Error, context || undefined);

      // Add CORS headers to error responses
      addCorsHeaders(response, origin);

      return response;
    }
  };
}

/**
 * Extracts validated path segments from params
 */
export function extractPath(params: any): string {
  const raw = params?.path;
  const segments = Array.isArray(raw)
    ? raw
    : typeof raw === 'string' && raw.length > 0
      ? [raw]
      : [];

  return '/' + sanitizeProxySegments(segments);
}

/**
 * Extracts a validated path using the service's Hono mount prefix.
 */
export function extractServicePath(serviceName: string, params: any): string {
  const safeService = sanitizeProxySegments([serviceName]);
  return `/api/${safeService}${extractPath(params)}`;
}

/**
 * Guards BFF proxies when the downstream service lacks route-level RBAC.
 */
export function requireServiceRole(
  context: RequestContext | null,
  allowedRoles: readonly UserRole[],
  serviceName: string
): void {
  if (!context || !allowedRoles.includes(context.role)) {
    throw new AuthenticationError(
      `Insufficient permissions for ${serviceName} service`,
      403
    );
  }
}

/**
 * Forwards request to service with proper headers, timeout, and SSRF protections
 */
export async function forwardRequest(
  serviceUrl: string,
  path: string,
  request: NextRequest,
  context: RequestContext | null
): Promise<NextResponse> {
  const rawSegments = path.replace(/^\/+/, '').split('/');
  const safePath = sanitizeProxySegments(rawSegments);

  let targetUrl: string;
  try {
    const base = new URL(serviceUrl);
    const target = new URL(`/${safePath}`, base);
    if (request.nextUrl.search) {
      target.search = request.nextUrl.search;
    }
    if (target.origin !== base.origin) {
      throw new ValidationError('Upstream URL origin mismatch');
    }
    targetUrl = target.toString();
  } catch (err) {
    if (err instanceof ValidationError) {
      throw err;
    }
    throw new ValidationError('Invalid upstream proxy URL');
  }

  // Preserve raw request body for non-GET/HEAD requests (including falsy JSON values)
  let rawBody: string | undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const text = await request.text();
    if (text.length > 0) {
      rawBody = text;
    }
  }

  // Prepare headers
  const headers: Record<string, string> = {
    'Content-Type': request.headers.get('content-type') || 'application/json',
  };

  // Prefer minted Clerk session token over raw client Authorization header to prevent identity split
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

  // Add context headers
  if (context) {
    headers['X-Correlation-Id'] = context.correlationId;
    headers['X-User-Id'] = context.userId;
    headers['X-User-Role'] = context.role;
  }

  // Make request to service with timeout and manual redirect handling
  let response: Response;
  try {
    response = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(DEFAULT_PROXY_TIMEOUT_MS),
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
            ? 'Upstream service request timed out'
            : 'Upstream service is currently unavailable',
        },
      },
      {
        status: isTimeout ? 504 : 502,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }

  // Handle empty-body status codes cleanly (204/304)
  if (response.status === 204 || response.status === 304) {
    return new NextResponse(null, {
      status: response.status,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  // Preserve response format based on upstream content-type
  const contentType = response.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    try {
      const data = await response.json();
      return NextResponse.json(data, {
        status: response.status,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return NextResponse.json(
        {
          error: {
            code: 'UPSTREAM_INVALID_JSON',
            message: 'Upstream service returned invalid JSON',
          },
        },
        {
          status: 502,
          headers: { 'Cache-Control': 'no-store' },
        }
      );
    }
  }

  if (contentType.includes('text/')) {
    const text = await response.text();
    return new NextResponse(text, {
      status: response.status,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
      },
    });
  }

  const buffer = await response.arrayBuffer();
  return new NextResponse(buffer, {
    status: response.status,
    headers: contentType
      ? { 'Content-Type': contentType, 'Cache-Control': 'no-store' }
      : { 'Cache-Control': 'no-store' },
  });
}
