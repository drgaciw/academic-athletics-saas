import type { Context } from 'hono'
import { canAccessOwnedRecord, getUser, type Permission } from '@aah/auth'
import { ForbiddenError } from '@aah/api-utils'
import { prisma } from '@aah/database'

/**
 * Ensure the caller may access the user record `targetUserId` (User.id).
 * Everyone may access their own; students may access nobody else's; other
 * roles need `permission`. Role and identity come from the database.
 */
export async function assertUserAccess(
  c: Context,
  targetUserId: string,
  permission: Permission
): Promise<void> {
  const { clerkId } = getUser(c)

  const viewer = await prisma.user.findUnique({
    where: { clerkId },
    select: { id: true, role: true },
  })

  const allowed =
    viewer !== null &&
    canAccessOwnedRecord(
      { databaseRole: viewer.role, isOwner: viewer.id === targetUserId },
      permission
    )

  if (!allowed) {
    throw new ForbiddenError('You do not have access to this user record')
  }
}
