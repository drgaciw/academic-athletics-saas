/**
 * Security Headers Middleware & Origin Parsing Helpers
 * Applies defensive HTTP security headers to all responses (including 404/error responses).
 */

import type { Context, MiddlewareHandler } from 'hono';

export interface SecurityHeadersOptions {
  /**
   * Emit Strict-Transport-Security header.
   * Defaults to true when NODE_ENV === 'production', false otherwise.
   */
  hsts?: boolean;

  /**
   * Enforce Cache-Control: no-store on /api/ routes.
   * @default true
   */
  noStoreApi?: boolean;

  /**
   * Override default Content-Security-Policy header.
   */
  contentSecurityPolicy?: string;

  /**
   * Override default Referrer-Policy header.
   */
  referrerPolicy?: string;

  /**
   * Override default Permissions-Policy header.
   */
  permissionsPolicy?: string;

  /**
   * Override default X-Frame-Options header.
   */
  frameOptions?: string;
}

export interface ParseAllowedOriginsOptions {
  /**
   * When true, wildcard '*' entries are stripped/rejected.
   */
  credentials?: boolean;

  /**
   * Fallback origins used when input is empty or all entries are filtered out.
   * @default ['http://localhost:3000']
   */
  fallback?: string[];
}

const DEFAULT_FALLBACK_ORIGINS = ['http://localhost:3000'];

/**
 * Parse comma-separated CORS allowed origins safely.
 * Splits by comma, trims whitespace, drops empty strings, and strips '*'
 * when credentials are enabled. Falls back safely if nothing valid remains.
 */
export function parseAllowedOrigins(
  raw: string | undefined,
  options: ParseAllowedOriginsOptions = {}
): string[] {
  const { credentials = false, fallback = DEFAULT_FALLBACK_ORIGINS } = options;

  const parsed = (raw ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && (!credentials || entry !== '*'));

  if (parsed.length > 0) {
    return parsed;
  }

  const safeFallback = fallback
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && (!credentials || entry !== '*'));

  return safeFallback.length > 0 ? safeFallback : [...DEFAULT_FALLBACK_ORIGINS];
}

/**
 * Apply defensive HTTP security headers to every response (including 404 and error responses).
 */
export function securityHeadersMiddleware(
  options: SecurityHeadersOptions = {}
): MiddlewareHandler {
  const {
    hsts,
    noStoreApi = true,
    contentSecurityPolicy = "default-src 'none'; frame-ancestors 'none'",
    referrerPolicy = 'strict-origin-when-cross-origin',
    permissionsPolicy = 'camera=(), microphone=(), geolocation=()',
    frameOptions = 'DENY',
  } = options;

  return async (c: Context, next) => {
    await next();

    let headers = c.res.headers;
    try {
      headers.set('X-Content-Type-Options', 'nosniff');
    } catch {
      c.res = new Response(c.res.body, {
        status: c.res.status,
        statusText: c.res.statusText,
        headers: new Headers(c.res.headers),
      });
      headers = c.res.headers;
      headers.set('X-Content-Type-Options', 'nosniff');
    }
    headers.set('X-Frame-Options', frameOptions);
    headers.set('Referrer-Policy', referrerPolicy);
    headers.set('Permissions-Policy', permissionsPolicy);
    headers.set('Content-Security-Policy', contentSecurityPolicy);
    headers.set('X-Permitted-Cross-Domain-Policies', 'none');

    const enableHsts = hsts ?? process.env.NODE_ENV === 'production';
    if (enableHsts) {
      headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
    }

    if (noStoreApi && c.req.path.startsWith('/api/')) {
      const existingCacheControl = headers.get('Cache-Control');
      if (!existingCacheControl) {
        headers.set('Cache-Control', 'no-store, max-age=0');
      } else {
        const lower = existingCacheControl.toLowerCase();
        if (!lower.includes('no-store')) {
          if (lower.includes('no-cache')) {
            headers.set('Cache-Control', `no-store, ${existingCacheControl}`);
          } else {
            headers.set('Cache-Control', 'no-store, max-age=0');
          }
        }
      }
    }
  };
}
