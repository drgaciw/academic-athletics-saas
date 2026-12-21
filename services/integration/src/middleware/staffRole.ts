import type { MiddlewareHandler } from 'hono';
import { getUser } from '@aah/auth';
import { ForbiddenError } from '@aah/api-utils';
import { prisma } from '@aah/database';

/** Matches the roles the main app allows through its integration proxy. */
const ALLOWED_ROLES = new Set<string>(['ADMIN', 'COMPLIANCE']);

/**
 * Allow only admin and compliance staff. Must run after requireAuth().
 *
 * The role is read from the database, not the session token: a token without a
 * role claim is treated as a student, and an old token can carry a role the
 * person no longer has.
 */
export function requireStaffRole(): MiddlewareHandler {
  return async (c, next) => {
    const { clerkId } = getUser(c);
    const caller = await prisma.user.findUnique({
      where: { clerkId },
      select: { role: true },
    });

    if (!caller || !ALLOWED_ROLES.has(caller.role)) {
      throw new ForbiddenError('You do not have access to the integration service');
    }

    await next();
  };
}
