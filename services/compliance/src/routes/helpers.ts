import { prisma } from '@aah/database'

/**
 * Safely format a student's display name, falling back to studentId instead of "null null".
 */
export function formatStudentName(
  student: { firstName?: string | null; lastName?: string | null },
  fallbackId: string
): string {
  const parts = [student.firstName?.trim(), student.lastName?.trim()].filter(
    (part): part is string => Boolean(part)
  )
  return parts.length > 0 ? parts.join(' ') : fallbackId
}

/**
 * Compute dynamic current term and academic year (e.g. "Fall 2026" / "2026-2027").
 */
export function getCurrentAcademicPeriod(now: Date = new Date()): {
  term: string
  academicYear: string
} {
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth() // 0-indexed: 0 = Jan, 7 = Aug

  if (month >= 7) {
    return {
      term: `Fall ${year}`,
      academicYear: `${year}-${year + 1}`,
    }
  }
  if (month >= 5) {
    return {
      term: `Summer ${year}`,
      academicYear: `${year - 1}-${year}`,
    }
  }
  return {
    term: `Spring ${year}`,
    academicYear: `${year - 1}-${year}`,
  }
}

export interface CreditDataOverrides {
  termCreditHours?: number
  completedCredits?: number
  degreeRequiredCredits?: number
}

export interface ResolvedCreditData {
  termCredits: number
  completedCredits: number
  degreeRequiredCredits: number
}

/**
 * Derive real termCredits (from active Schedule) and completedCredits (from completed DegreeProgress)
 * instead of blindly reusing studentProfile.creditHours for every metric.
 */
export async function resolveStudentCreditData(
  studentProfileId: string,
  fallbackCreditHours: number,
  overrides: CreditDataOverrides = {}
): Promise<ResolvedCreditData> {
  const degreeRequiredCredits = overrides.degreeRequiredCredits ?? 120

  let completedCredits = overrides.completedCredits
  if (completedCredits === undefined) {
    const completedRows = await prisma.degreeProgress.findMany({
      where: {
        studentId: studentProfileId,
        status: 'COMPLETED',
      },
      select: { credits: true },
    })
    completedCredits =
      completedRows.length > 0
        ? completedRows.reduce((sum, row) => sum + (row.credits || 0), 0)
        : fallbackCreditHours
  }

  let termCredits = overrides.termCreditHours
  if (termCredits === undefined) {
    const activeSchedule = await prisma.schedule.findFirst({
      where: {
        studentId: studentProfileId,
        status: { in: ['ENROLLED', 'APPROVED'] },
      },
      orderBy: { updatedAt: 'desc' },
      select: { totalCredits: true },
    })
    termCredits =
      activeSchedule && typeof activeSchedule.totalCredits === 'number'
        ? activeSchedule.totalCredits
        : fallbackCreditHours
  }

  return {
    termCredits,
    completedCredits,
    degreeRequiredCredits,
  }
}
