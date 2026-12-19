import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { prisma } from '@aah/database';

const ALLOWED_EVALS_ROLES = new Set(['ADMIN', 'COMPLIANCE', 'STAFF']);

/**
 * Verifies authenticated ADMIN, COMPLIANCE, or STAFF access for /api/evals/** endpoints.
 * Returns a 401/403 NextResponse when denied, or `null` when allowed.
 */
export async function requireEvalsAccess(): Promise<NextResponse | null> {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { clerkId: userId },
    select: { role: true },
  });

  if (!user || !ALLOWED_EVALS_ROLES.has(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  return null;
}
