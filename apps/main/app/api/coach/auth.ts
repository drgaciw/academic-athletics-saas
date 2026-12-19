import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { prisma } from '@aah/database';

const ALLOWED_COACH_API_ROLES = new Set(['COACH', 'ADMIN', 'STAFF']);

export const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

export type CoachApiAuthResult =
  | { ok: true; clerkId: string; userId: string; role: string }
  | { ok: false; response: NextResponse };

export async function requireCoachApiAccess(): Promise<CoachApiAuthResult> {
  const { userId: clerkId } = await auth();
  if (!clerkId) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Authentication required' } },
        { status: 401, headers: NO_STORE_HEADERS }
      ),
    };
  }

  const user = await prisma.user.findUnique({
    where: { clerkId },
    select: { id: true, role: true },
  });

  if (!user || !ALLOWED_COACH_API_ROLES.has(user.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: { code: 'FORBIDDEN', message: 'Insufficient permissions for coach API' } },
        { status: 403, headers: NO_STORE_HEADERS }
      ),
    };
  }

  return { ok: true, clerkId, userId: user.id, role: user.role };
}
