/**
 * Continuing Eligibility Routes
 * Validate continuing eligibility for current student-athletes
 */

import { Hono } from 'hono'
import { getUser, checkPermission } from '@aah/auth'
import {
  successResponse,
  validateRequest,
  getValidated,
  NotFoundError,
  ForbiddenError,
} from '@aah/api-utils'
import { prisma } from '@aah/database'
import { z } from 'zod'
import { validateContinuingEligibility } from '../services/rules-engine'
import {
  formatStudentName,
  getCurrentAcademicPeriod,
  resolveStudentCreditData,
} from './helpers'

const routes = new Hono()

const continuingEligibilitySchema = z.object({
  studentId: z.string().min(1),
  term: z.string().min(1).optional(),
  academicYear: z.string().min(1).optional(),
  enrollmentDate: z.string().min(1).optional(),
  termCreditHours: z.number().min(0).optional(),
  completedCredits: z.number().min(0).optional(),
  degreeRequiredCredits: z.number().positive().optional(),
  coreCourses: z.number().int().min(0).optional(),
  coreGpa: z.number().min(0).max(4.0).optional(),
})

/**
 * POST /api/compliance/continuing
 * Validate continuing eligibility for current student-athlete
 */
routes.post(
  '/continuing',
  validateRequest(continuingEligibilitySchema, 'json'),
  async (c) => {
    const currentUser = getUser(c)
    const correlationId = c.get('correlationId')
    const input = getValidated<z.infer<typeof continuingEligibilitySchema>>(c, 'json')

    try {
      checkPermission(c, 'compliance:validate')
    } catch (error) {
      throw new ForbiddenError('You do not have permission to validate eligibility')
    }

    const student = await prisma.user.findFirst({
      where: {
        studentProfile: {
          studentId: input.studentId,
        },
      },
      include: {
        studentProfile: true,
      },
    })

    if (!student || !student.studentProfile) {
      throw new NotFoundError('Student not found', 'student')
    }

    const fallbackCredits = student.studentProfile.creditHours || 0
    const { termCredits, completedCredits, degreeRequiredCredits } =
      await resolveStudentCreditData(student.studentProfile.id, fallbackCredits, {
        termCreditHours: input.termCreditHours,
        completedCredits: input.completedCredits,
        degreeRequiredCredits: input.degreeRequiredCredits,
      })

    const studentData = {
      studentId: student.studentProfile.studentId,
      firstName: student.firstName || '',
      lastName: student.lastName || '',
      enrollmentDate: input.enrollmentDate || student.createdAt.toISOString(),
      gpa: student.studentProfile.gpa || 0,
      cumulativeGpa: student.studentProfile.gpa || 0,
      creditHours: termCredits,
      totalCreditHours: completedCredits,
      isFullTime: termCredits >= 12,
      degreeRequiredCredits,
      completedCredits,
      coreCourses: input.coreCourses,
      coreGpa: input.coreGpa,
    }

    const result = validateContinuingEligibility(studentData)

    const defaultPeriod = getCurrentAcademicPeriod()
    const resolvedTerm = input.term || defaultPeriod.term
    const resolvedAcademicYear = input.academicYear || defaultPeriod.academicYear
    const nextEligibilityStatus = result.isEligible ? 'ELIGIBLE' : 'INELIGIBLE'
    const progressPercent =
      degreeRequiredCredits > 0 ? (completedCredits / degreeRequiredCredits) * 100 : 0

    const [complianceRecord] = await prisma.$transaction([
      prisma.complianceRecord.create({
        data: {
          studentId: student.studentProfile.id,
          termGpa: studentData.gpa,
          cumulativeGpa: studentData.cumulativeGpa,
          creditHours: studentData.creditHours,
          progressPercent,
          isEligible: result.isEligible,
          violations: result.violations.length > 0 ? (result.violations as object) : undefined,
          ruleVersion: result.ruleVersion,
          term: resolvedTerm,
          academicYear: resolvedAcademicYear,
          reviewedBy: currentUser.userId,
          reviewedAt: new Date(),
        },
      }),
      prisma.studentProfile.update({
        where: { id: student.studentProfile.id },
        data: { eligibilityStatus: nextEligibilityStatus },
      }),
    ])

    return c.json(successResponse({
      studentId: student.studentProfile.studentId,
      studentName: formatStudentName(student, student.studentProfile.studentId),
      eligibility: {
        isEligible: result.isEligible,
        checkedAt: result.checkedAt,
        ruleVersion: result.ruleVersion,
      },
      violations: result.violations,
      warnings: result.warnings,
      recommendations: result.recommendations,
      complianceRecordId: complianceRecord.id,
    }, correlationId))
  }
)

export default routes
