import type { Context } from 'hono'
import { canAccessOwnedRecord, getOptionalUser } from '@aah/auth'
import { prisma } from '@aah/database'

/**
 * Check that the caller may access data about `studentId` (the institutional
 * StudentProfile.studentId). Returns an error response to send, or null when
 * access is allowed.
 *
 * The caller is the user verified by requireAuth(), never `X-User-Id`. Their role
 * comes from the database, because a session token without a role claim is
 * treated as a student, which would misjudge staff.
 */
export async function denyUnlessStudentAccess(
  c: Context,
  studentId: string
): Promise<Response | null> {
  const user = getOptionalUser(c)
  if (!user) {
    return c.json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, 401)
  }

  const viewer = await prisma.user.findUnique({
    where: { clerkId: user.clerkId },
    select: { role: true, studentProfile: { select: { studentId: true } } },
  })

  const allowed =
    viewer !== null &&
    canAccessOwnedRecord(
      {
        databaseRole: viewer.role,
        isOwner: viewer.studentProfile?.studentId === studentId,
      },
      'student:read'
    )

  if (allowed) return null

  return c.json(
    { error: { code: 'FORBIDDEN', message: 'You do not have access to this student record' } },
    403
  )
}
