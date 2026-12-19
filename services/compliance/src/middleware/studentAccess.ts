import { ForbiddenError } from '@aah/api-utils'

const NON_STUDENT_STAFF_ROLES = new Set([
  'ADMIN',
  'STAFF',
  'COMPLIANCE',
  'COACH',
  'FACULTY',
  'ADVISOR',
  'MENTOR',
])

export interface ComplianceActor {
  id?: string
  userId?: string
  clerkId?: string
  role?: string
}

export interface TargetStudentRecord {
  id: string
  clerkId?: string | null
  studentProfile?: {
    studentId?: string | null
  } | null
}

/**
 * Prevents IDOR when a STUDENT/STUDENT_ATHLETE reads compliance status, violations, or audit logs.
 */
export function assertCanReadStudentCompliance(
  actor: ComplianceActor | undefined,
  target: TargetStudentRecord
): void {
  if (!actor) {
    throw new ForbiddenError('Authentication required to view student compliance records')
  }

  const normalizedRole = String(actor.role ?? '').toUpperCase()
  if (NON_STUDENT_STAFF_ROLES.has(normalizedRole)) {
    return
  }

  const actorIds = new Set(
    [actor.id, actor.userId, actor.clerkId].filter((v): v is string => Boolean(v))
  )
  const ownsRecord =
    actorIds.has(target.id) ||
    (Boolean(target.clerkId) && actorIds.has(target.clerkId!)) ||
    (Boolean(target.studentProfile?.studentId) && actorIds.has(target.studentProfile!.studentId!))

  if (!ownsRecord) {
    throw new ForbiddenError('You may only view your own compliance records')
  }
}
