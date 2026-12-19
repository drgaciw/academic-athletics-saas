import { auth, currentUser } from '@clerk/nextjs/server';
import { NextRequest, NextResponse } from 'next/server';
import { buildUpstreamUrl } from '@/lib/proxy-path';
import { getSupportServiceUrl, toAiUserRole } from '@/lib/services';

export const runtime = 'nodejs';

type RouteParams = { params: Promise<{ path: string[] }> };

async function proxySupportRequest(req: NextRequest, params: RouteParams['params']) {
  const authContext = await auth();
  const { userId } = authContext;
  if (!userId) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Authentication required' } },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const user = await currentUser();
  const role = toAiUserRole(user?.publicMetadata?.role as string | undefined);
  const { path } = await params;
  const url = new URL(req.url);
  const serviceUrl = getSupportServiceUrl();
  const correlationId = crypto.randomUUID();

  let targetUrl: string;
  try {
    targetUrl = buildUpstreamUrl(serviceUrl, '/api/support', path, url.search);
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Invalid support service path' } },
      {
        status: 400,
        headers: {
          'X-Request-Id': correlationId,
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const headers: Record<string, string> = {
    'X-User-Id': userId,
    'X-User-Role': role,
    'X-Correlation-Id': correlationId,
  };

  // Prefer minted Clerk session token over raw client Authorization header
  const token = await authContext.getToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    const authHeader = req.headers.get('authorization');
    if (authHeader) {
      headers.Authorization = authHeader;
    }
  }

  const contentType = req.headers.get('content-type');
  if (contentType) {
    headers['Content-Type'] = contentType;
  }

  const init: RequestInit = {
    method: req.method,
    headers,
    signal: AbortSignal.timeout(30000),
    redirect: 'manual',
  };

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    init.body = await req.text();
  }

  let response: Response;
  try {
    response = await fetch(targetUrl, init);
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    return NextResponse.json(
      {
        error: {
          code: isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNAVAILABLE',
          message: isTimeout
            ? 'Support service timed out'
            : 'Support service is currently unavailable',
        },
      },
      {
        status: isTimeout ? 504 : 502,
        headers: {
          'X-Request-Id': correlationId,
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  if (response.status === 204 || response.status === 304) {
    return new NextResponse(null, {
      status: response.status,
      headers: {
        'X-Request-Id': correlationId,
        'Cache-Control': 'no-store',
      },
    });
  }

  let data: unknown = null;
  const responseType = response.headers.get('content-type') ?? '';
  if (responseType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = { error: { code: 'UPSTREAM', message: 'Support service returned invalid JSON' } };
    }
  } else {
    data = { error: { code: 'UPSTREAM', message: 'Support service returned a non-JSON response' } };
  }

  return NextResponse.json(data, {
    status: response.status,
    headers: {
      'X-Request-Id': correlationId,
      'Cache-Control': 'no-store',
    },
  });
}

export async function GET(req: NextRequest, context: RouteParams) {
  return proxySupportRequest(req, context.params);
}

export async function POST(req: NextRequest, context: RouteParams) {
  return proxySupportRequest(req, context.params);
}

export async function PUT(req: NextRequest, context: RouteParams) {
  return proxySupportRequest(req, context.params);
}

export async function PATCH(req: NextRequest, context: RouteParams) {
  return proxySupportRequest(req, context.params);
}

export async function DELETE(req: NextRequest, context: RouteParams) {
  return proxySupportRequest(req, context.params);
}
