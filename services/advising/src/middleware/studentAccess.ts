import { ForbiddenError } from '@aah/api-utils'
import type { UserContext } from '@aah/auth'

const NON_STUDENT_STAFF_ROLES = new Set([
  'ADMIN',
  'STAFF',
  'COMPLIANCE',
  'COACH',
  'FACULTY',
  'ADVISOR',
  'MENTOR',
])

export interface AdvisingActor {
  id?: string
  userId?: string
  clerkId?: string
  studentId?: string | null
  studentProfileId?: string | null
  role?: string
}

/**
 * Prevents IDOR when a STUDENT/STUDENT_ATHLETE accesses advising endpoints
 * (conflicts, schedule, degree-progress, recommendations, validate-schedule)
 * for another student.
 */
export function assertCanAccessStudentAdvising(
  actor: AdvisingActor | UserContext | undefined,
  targetStudentId: string
): void {
  if (!actor) {
    throw new ForbiddenError('Authentication required to access advising records')
  }

  const normalizedRole = String(actor.role ?? '').toUpperCase()
  if (NON_STUDENT_STAFF_ROLES.has(normalizedRole)) {
    return
  }

  const actorIds = new Set(
    [
      'id' in actor ? actor.id : undefined,
      actor.userId,
      actor.clerkId,
      actor.studentId,
      actor.studentProfileId,
    ].filter((v): v is string => Boolean(v))
  )

  if (!targetStudentId || !actorIds.has(targetStudentId)) {
    throw new ForbiddenError('You may only access your own advising records')
  }
}
