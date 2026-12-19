/**
 * CORS Middleware
 * Handles Cross-Origin Resource Sharing configuration
 */

import { NextResponse } from 'next/server';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://aah.vercel.app',
];

function getAllowedOrigins(): string[] {
  const configured = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').trim();
  return Array.from(new Set([...configured, appUrl, ...DEFAULT_ALLOWED_ORIGINS]));
}

const ALLOWED_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

const ALLOWED_HEADERS = [
  'Content-Type',
  'Authorization',
  'X-Requested-With',
  'Accept',
  'Origin',
];

const EXPOSED_HEADERS = [
  'X-RateLimit-Limit',
  'X-RateLimit-Remaining',
  'X-RateLimit-Reset',
  'X-Request-Id',
];

function ensureVaryOrigin(headers: Headers): void {
  const existing = headers.get('Vary');
  if (!existing) {
    headers.set('Vary', 'Origin');
    return;
  }
  const values = existing.split(',').map((v) => v.trim().toLowerCase());
  if (!values.includes('origin')) {
    headers.set('Vary', `${existing}, Origin`);
  }
}

/**
 * Adds CORS headers to response
 */
export function addCorsHeaders(response: NextResponse, origin?: string): void {
  ensureVaryOrigin(response.headers);

  if (!origin || !isOriginAllowed(origin)) {
    response.headers.delete('Access-Control-Allow-Origin');
    response.headers.delete('Access-Control-Allow-Credentials');
    return;
  }

  response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set('Access-Control-Allow-Credentials', 'true');
  response.headers.set(
    'Access-Control-Allow-Methods',
    ALLOWED_METHODS.join(', ')
  );
  response.headers.set(
    'Access-Control-Allow-Headers',
    ALLOWED_HEADERS.join(', ')
  );
  response.headers.set(
    'Access-Control-Expose-Headers',
    EXPOSED_HEADERS.join(', ')
  );
  response.headers.set('Access-Control-Max-Age', '86400'); // 24 hours
}

/**
 * Handles CORS preflight requests
 */
export function handleCorsPreFlight(origin?: string): NextResponse {
  const response = new NextResponse(null, { status: 204 });
  addCorsHeaders(response, origin);
  return response;
}

/**
 * Validates origin is allowed
 */
export function isOriginAllowed(origin: string): boolean {
  return getAllowedOrigins().includes(origin);
}
