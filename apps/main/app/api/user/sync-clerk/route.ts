/**
 * Public Clerk webhook ingress.
 *
 * This route intentionally bypasses user-session auth and preserves the raw
 * request body so the user service can verify the Svix signature.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServiceUrl } from '@/lib/services';

const userServiceBaseUrl = getServiceUrl('user').replace(/\/$/, '');
const SYNC_CLERK_TIMEOUT_MS = 15_000;

export async function POST(request: NextRequest) {
  const body = await request.text();
  const headers: Record<string, string> = {
    'Content-Type': request.headers.get('content-type') ?? 'application/json',
  };

  for (const name of ['svix-id', 'svix-timestamp', 'svix-signature']) {
    const value = request.headers.get(name);
    if (value) {
      headers[name] = value;
    }
  }

  let response: Response;
  try {
    response = await fetch(`${userServiceBaseUrl}/api/user/sync-clerk`, {
      method: 'POST',
      headers,
      body,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(SYNC_CLERK_TIMEOUT_MS),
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
            ? 'User sync service timed out'
            : 'User sync service is currently unavailable',
        },
      },
      {
        status: isTimeout ? 504 : 502,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }

  const responseBody = await response.text();

  return new NextResponse(responseBody, {
    status: response.status,
    headers: {
      'Content-Type': response.headers.get('content-type') ?? 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}
