/**
 * Violations Routes
 * Get eligibility violations for students
 */

import { Hono } from 'hono'
import { getUser, checkPermission } from '@aah/auth'
import {
  successResponse,
  NotFoundError,
  ForbiddenError,
} from '@aah/api-utils'
import { prisma } from '@aah/database'
import { assertCanReadStudentCompliance } from '../middleware/studentAccess'
import { formatStudentName } from './helpers'

const routes = new Hono()

/**
 * GET /api/compliance/violations/:studentId
 * Get eligibility violations for a student
 */
routes.get('/violations/:studentId', async (c) => {
  const studentId = c.req.param('studentId')
  const currentUser = getUser(c)
  const correlationId = c.get('correlationId')
  const statusFilter = c.req.query('status')

  try {
    checkPermission(c, 'compliance:read')
  } catch (error) {
    throw new ForbiddenError('You do not have permission to view violations')
  }

  const student = await prisma.user.findFirst({
    where: {
      studentProfile: {
        studentId: studentId,
      },
    },
    include: {
      studentProfile: {
        include: {
          complianceRecords: {
            where: {
              isEligible: false,
            },
            orderBy: {
              createdAt: 'desc',
            },
          },
        },
      },
    },
  })

  if (!student || !student.studentProfile) {
    throw new NotFoundError('Student not found', 'student')
  }

  assertCanReadStudentCompliance(currentUser, student)

  const complianceViolations = await prisma.complianceViolation.findMany({
    where: {
      studentId: student.studentProfile.id,
      ...(statusFilter ? { status: statusFilter } : {}),
    },
    include: {
      rule: {
        select: {
          ruleCode: true,
          title: true,
          category: true,
          ruleType: true,
          version: true,
        },
      },
    },
    orderBy: {
      detectedAt: 'desc',
    },
  })

  const violations = complianceViolations.map((v) => ({
    id: v.id,
    ruleId: v.ruleId,
    ruleCode: v.rule?.ruleCode ?? null,
    ruleTitle: v.rule?.title ?? null,
    severity: v.severity,
    violationType: v.violationType,
    description: v.description,
    status: v.status,
    detectedAt: v.detectedAt,
    resolvedAt: v.resolvedAt,
    resolution: v.resolution,
    resolvedBy: v.resolvedBy,
  }))

  const recordViolations = (student.studentProfile.complianceRecords ?? [])
    .filter((record) => record.violations)
    .map((record) => ({
      recordId: record.id,
      checkedAt: record.createdAt,
      violations: record.violations,
      ruleVersion: record.ruleVersion,
    }))

  const activeViolations = violations.filter((v) => v.status === 'ACTIVE').length
  const resolvedViolations = violations.filter(
    (v) => v.status === 'RESOLVED' || v.status === 'WAIVED'
  ).length

  return c.json(successResponse({
    studentId: student.studentProfile.studentId,
    studentName: formatStudentName(student, student.studentProfile.studentId),
    totalViolations: violations.length,
    activeViolations,
    resolvedViolations,
    violations,
    recordViolations,
  }, correlationId))
})

export default routes
