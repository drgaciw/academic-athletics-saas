/**
 * Check Eligibility Routes
 * Main endpoint for comprehensive eligibility validation
 */

import { Hono } from 'hono'
import { getUser, checkPermission } from '@aah/auth'
import {
  successResponse,
  validateRequest,
  NotFoundError,
  ForbiddenError,
} from '@aah/api-utils'
import { prisma } from '@aah/database'
import { z } from 'zod'
import { checkEligibility, getEligibilitySummary } from '../services/rules-engine'
import {
  formatStudentName,
  getCurrentAcademicPeriod,
  resolveStudentCreditData,
} from './helpers'

const routes = new Hono()

// =============================================================================
// SCHEMAS
// =============================================================================

const checkEligibilitySchema = z
  .object({
    studentId: z.string().min(1),
    isIncomingFreshman: z.boolean().optional().default(false),
    term: z.string().min(1).optional(),
    academicYear: z.string().min(1).optional(),
    enrollmentDate: z.string().min(1).optional(),
    termCreditHours: z.number().min(0).optional(),
    completedCredits: z.number().min(0).optional(),
    degreeRequiredCredits: z.number().positive().optional(),
    coreCourses: z.number().int().min(0).optional(),
    coreGpa: z.number().min(0).max(4.0).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.isIncomingFreshman) {
      if (data.coreCourses === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['coreCourses'],
          message: 'coreCourses is required when isIncomingFreshman is true',
        })
      }
      if (data.coreGpa === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['coreGpa'],
          message: 'coreGpa is required when isIncomingFreshman is true',
        })
      }
    }
  })

type CheckEligibilityInput = z.infer<typeof checkEligibilitySchema>

// =============================================================================
// ROUTES
// =============================================================================

/**
 * POST /api/compliance/check-eligibility
 * Perform comprehensive eligibility check for a student
 * 
 * Authorization:
 * - Requires compliance:validate permission
 */
routes.post(
  '/check-eligibility',
  validateRequest(checkEligibilitySchema, 'json'),
  async (c) => {
    const currentUser = getUser(c)
    const correlationId = c.get('correlationId')
    const input = c.get('validated_json') as CheckEligibilityInput

    // Check permission
    try {
      checkPermission(c, 'compliance:validate')
    } catch (error) {
      throw new ForbiddenError('You do not have permission to validate eligibility')
    }

    // Fetch student data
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

    // Prepare student data for validation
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

    // Perform eligibility check
    const result = checkEligibility(studentData, input.isIncomingFreshman)

    const defaultPeriod = getCurrentAcademicPeriod()
    const resolvedTerm = input.term || defaultPeriod.term
    const resolvedAcademicYear = input.academicYear || defaultPeriod.academicYear
    const nextEligibilityStatus = result.isEligible ? 'ELIGIBLE' : 'INELIGIBLE'
    const progressPercent =
      degreeRequiredCredits > 0 ? (completedCredits / degreeRequiredCredits) * 100 : 0

    // Persist ComplianceRecord and update StudentProfile.eligibilityStatus atomically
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

    // Get summary
    const summary = getEligibilitySummary(result)

    return c.json(successResponse({
      studentId: student.studentProfile.studentId,
      studentName: formatStudentName(student, student.studentProfile.studentId),
      eligibility: {
        isEligible: result.isEligible,
        summary,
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
