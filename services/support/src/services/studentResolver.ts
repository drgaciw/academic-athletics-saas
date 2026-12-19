import { prisma } from '@aah/database'
import { AppError } from '../middleware/errorHandler'

export interface ResolvedStudentProfile {
  id: string
  userId: string
  athleticSchedule: unknown
}

/**
 * Resolve a StudentProfile.id, institutional studentId, or User.id to the student's
 * StudentProfile record (including User.id for Prisma FKs that reference User.id).
 */
export async function resolveStudentProfile(
  studentProfileOrUserId: string
): Promise<ResolvedStudentProfile | null> {
  return prisma.studentProfile.findFirst({
    where: {
      OR: [
        { id: studentProfileOrUserId },
        { studentId: studentProfileOrUserId },
        { userId: studentProfileOrUserId },
      ],
    },
    select: {
      id: true,
      userId: true,
      athleticSchedule: true,
    },
  })
}

/**
 * Resolve any student identifier (StudentProfile.id, studentId, or User.id)
 * to the canonical User.id required by support Prisma foreign keys.
 */
export async function resolveStudentUserId(
  studentProfileOrUserId: string
): Promise<string> {
  const profile = await resolveStudentProfile(studentProfileOrUserId)
  if (!profile) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student not found')
  }
  return profile.userId
}
