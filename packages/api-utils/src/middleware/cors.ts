/**
 * CORS Middleware
 * Cross-Origin Resource Sharing configuration
 */

import type { Context, MiddlewareHandler } from 'hono';

/**
 * CORS configuration options
 */
export interface CorsOptions {
  origin?: string | string[] | ((origin: string) => boolean);
  methods?: string[];
  allowedHeaders?: string[];
  exposedHeaders?: string[];
  credentials?: boolean;
  maxAge?: number;
}

/**
 * Default CORS options
 */
const defaultOptions: CorsOptions = {
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
  exposedHeaders: ['X-Request-ID', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'],
  credentials: false,
  maxAge: 86400, // 24 hours
};

type OriginDecision =
  | { allowed: false; allowOriginHeader: null; isWildcard: boolean }
  | { allowed: true; allowOriginHeader: string; isWildcard: boolean };

/**
 * Evaluate the CORS origin policy without ever reflecting arbitrary origins for wildcard '*'.
 */
function resolveOriginDecision(
  requestOrigin: string,
  allowedOrigin: CorsOptions['origin'],
  credentials: boolean
): OriginDecision {
  if (!allowedOrigin) {
    return { allowed: false, allowOriginHeader: null, isWildcard: false };
  }

  if (allowedOrigin === '*') {
    if (credentials) {
      return { allowed: false, allowOriginHeader: null, isWildcard: true };
    }
    return { allowed: true, allowOriginHeader: '*', isWildcard: true };
  }

  if (typeof allowedOrigin === 'string') {
    if (requestOrigin && allowedOrigin === requestOrigin) {
      return { allowed: true, allowOriginHeader: requestOrigin, isWildcard: false };
    }
    return { allowed: false, allowOriginHeader: null, isWildcard: false };
  }

  if (Array.isArray(allowedOrigin)) {
    // Check explicit non-wildcard entries first
    if (requestOrigin && allowedOrigin.some((entry) => entry !== '*' && entry === requestOrigin)) {
      return { allowed: true, allowOriginHeader: requestOrigin, isWildcard: false };
    }
    // Wildcard inside array behaves like wildcard: never reflect, never allow with credentials
    if (allowedOrigin.includes('*')) {
      if (credentials) {
        return { allowed: false, allowOriginHeader: null, isWildcard: true };
      }
      return { allowed: true, allowOriginHeader: '*', isWildcard: true };
    }
    return { allowed: false, allowOriginHeader: null, isWildcard: false };
  }

  if (typeof allowedOrigin === 'function') {
    if (requestOrigin && allowedOrigin(requestOrigin)) {
      return { allowed: true, allowOriginHeader: requestOrigin, isWildcard: false };
    }
    return { allowed: false, allowOriginHeader: null, isWildcard: false };
  }

  return { allowed: false, allowOriginHeader: null, isWildcard: false };
}

/**
 * Append Origin to Vary header without duplicating it.
 */
function ensureVaryOrigin(c: Context): void {
  const existing = c.res.headers.get('Vary');
  if (!existing) {
    c.header('Vary', 'Origin');
    return;
  }
  const tokens = existing
    .split(',')
    .map((t) => t.trim().toLowerCase());
  if (!tokens.includes('origin')) {
    c.header('Vary', `${existing}, Origin`);
  }
}

/**
 * CORS middleware for Hono
 */
export function cors(options: CorsOptions = {}): MiddlewareHandler {
  const opts = { ...defaultOptions, ...options };
  const credentials = Boolean(opts.credentials);
  const isDynamicOrigin = opts.origin !== '*';

  return async (c: Context, next) => {
    const origin = c.req.header('Origin') || '';
    const requestMethod = c.req.method;
    const decision = resolveOriginDecision(origin, opts.origin, credentials);

    // Handle preflight requests
    if (requestMethod === 'OPTIONS') {
      const requestHeaders = c.req.header('Access-Control-Request-Headers');

      if (isDynamicOrigin) {
        ensureVaryOrigin(c);
      }

      if (decision.allowed && decision.allowOriginHeader) {
        c.header('Access-Control-Allow-Origin', decision.allowOriginHeader);
        if (credentials && !decision.isWildcard) {
          c.header('Access-Control-Allow-Credentials', 'true');
        }
      }

      if (opts.methods) {
        c.header('Access-Control-Allow-Methods', opts.methods.join(', '));
      }

      if (opts.allowedHeaders) {
        c.header('Access-Control-Allow-Headers', opts.allowedHeaders.join(', '));
      } else if (requestHeaders) {
        c.header('Access-Control-Allow-Headers', requestHeaders);
      }

      if (opts.maxAge) {
        c.header('Access-Control-Max-Age', opts.maxAge.toString());
      }

      return new Response(null, { status: 204, headers: c.res.headers });
    }

    if (isDynamicOrigin) {
      ensureVaryOrigin(c);
    }

    if (decision.allowed && decision.allowOriginHeader) {
      c.header('Access-Control-Allow-Origin', decision.allowOriginHeader);
      if (credentials && !decision.isWildcard) {
        c.header('Access-Control-Allow-Credentials', 'true');
      }
    }

    if (opts.exposedHeaders) {
      c.header('Access-Control-Expose-Headers', opts.exposedHeaders.join(', '));
    }

    await next();
  };
}

/**
 * Development CORS (allow all)
 */
export function devCors(): MiddlewareHandler {
  return cors({
    origin: '*',
    credentials: false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
  });
}

/**
 * Production CORS with specific origins
 */
export function prodCors(allowedOrigins: string[]): MiddlewareHandler {
  return cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
}

/**
 * Custom origin validator CORS
 */
export function customOriginCors(
  originValidator: (origin: string) => boolean,
  credentials = true
): MiddlewareHandler {
  return cors({
    origin: originValidator,
    credentials,
  });
}
