/**
 * Coach API Catch-All Handler
 * Real coach endpoints are implemented directly under /api/coach/{dashboard,students,updates}.
 * Unknown paths return a clean 404 rather than proxying to a nonexistent upstream port.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandler, requireServiceRole } from '@/lib/api/routeHandler';
import { handleCorsPreFlight } from '@/lib/middleware/cors';
import { RequestContext, UserRole } from '@/lib/types/services';

const allowedRoles = [UserRole.COACH, UserRole.ADMIN, UserRole.STAFF] as const;

async function handleUnknownCoachEndpoint(
  _request: NextRequest,
  context: RequestContext | null
): Promise<NextResponse> {
  requireServiceRole(context, allowedRoles, 'coach');
  return NextResponse.json(
    {
      error: {
        code: 'NOT_FOUND',
        message: 'Coach endpoint not found',
      },
    },
    {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

export const GET = createRouteHandler(handleUnknownCoachEndpoint, { serviceName: 'coach' });
export const POST = createRouteHandler(handleUnknownCoachEndpoint, { serviceName: 'coach' });
export const PUT = createRouteHandler(handleUnknownCoachEndpoint, { serviceName: 'coach' });
export const PATCH = createRouteHandler(handleUnknownCoachEndpoint, { serviceName: 'coach' });
export const DELETE = createRouteHandler(handleUnknownCoachEndpoint, { serviceName: 'coach' });

export async function OPTIONS(request: NextRequest) {
  return handleCorsPreFlight(request.headers.get('origin') ?? undefined);
}
