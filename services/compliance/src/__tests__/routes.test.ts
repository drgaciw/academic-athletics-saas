import { Hono } from 'hono'
import { createErrorHandler, createLogger } from '@aah/api-utils'
import { UserRole } from '@aah/auth'

const mockPrisma = {
  user: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  studentProfile: {
    update: jest.fn(),
  },
  degreeProgress: {
    findMany: jest.fn(),
  },
  schedule: {
    findFirst: jest.fn(),
  },
  complianceRecord: {
    create: jest.fn(),
    count: jest.fn(),
    findMany: jest.fn(),
  },
  complianceViolation: {
    findMany: jest.fn(),
  },
  regulationChange: {
    count: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
  },
  $transaction: jest.fn(),
}

jest.mock('@aah/database', () => ({
  prisma: mockPrisma,
}))

jest.mock('@aah/auth', () => {
  const actual = jest.requireActual('@aah/auth')
  return {
    ...actual,
    getUser: jest.fn(),
    checkPermission: jest.fn(),
  }
})

import { getUser, checkPermission } from '@aah/auth'
import regulationsRoutes from '../routes/regulations'
import checkEligibilityRoutes from '../routes/check-eligibility'
import continuingRoutes from '../routes/continuing'
import statusRoutes from '../routes/status'
import violationsRoutes from '../routes/violations'
import auditLogRoutes from '../routes/audit-log'

const mockGetUser = getUser as jest.Mock
const mockCheckPermission = checkPermission as jest.Mock

const logger = createLogger('compliance-test', { minLevel: 'error' })

function createTestApp() {
  const app = new Hono()
  app.onError(createErrorHandler(logger))
  app.route('/api/compliance', regulationsRoutes)
  app.route('/api/compliance', checkEligibilityRoutes)
  app.route('/api/compliance', continuingRoutes)
  app.route('/api/compliance', statusRoutes)
  app.route('/api/compliance', violationsRoutes)
  app.route('/api/compliance', auditLogRoutes)
  return app
}

describe('Compliance routes TDD fixes', () => {
  const app = createTestApp()

  beforeEach(() => {
    jest.clearAllMocks()
    mockCheckPermission.mockImplementation(() => true)
    mockGetUser.mockReturnValue({
      id: 'clerk_comp_1',
      userId: 'clerk_comp_1',
      clerkId: 'clerk_comp_1',
      role: UserRole.COMPLIANCE,
    })
    mockPrisma.$transaction.mockImplementation(async (ops: unknown[]) => Promise.all(ops))
  })

  describe('regulations routes', () => {
    it('GET /regulations/changes/:id resolves Clerk ID to DB user ID when loading acknowledgements', async () => {
      mockPrisma.user.findUnique
        .mockResolvedValueOnce(null) // by id
        .mockResolvedValueOnce({ id: 'db-user-comp-1' }) // by clerkId

      mockPrisma.regulationChange.findUnique.mockResolvedValue({
        id: 'chg-1',
        detectedAt: new Date('2026-09-01T00:00:00Z'),
        severity: 'HIGH',
        summary: 'Updated PTD threshold',
        classification: 'NCAA_PTD',
        impactedDomains: ['eligibility'],
        diffMetadata: null,
        materialityScore: 0.8,
        confidenceScore: 0.95,
        requiresManualReview: false,
        coachVisible: true,
        evidenceUrl: 'https://ncaa.org/rule',
        retrievalDate: new Date('2026-09-01T00:00:00Z'),
        title: 'PTD Update',
        source: { id: 'src-1', name: 'NCAA' },
        snapshot: null,
        acknowledgements: [{ id: 'ack-1', userId: 'db-user-comp-1' }],
        audienceMappings: [{ audience: 'COMPLIANCE' }],
      })

      const res = await app.request('/api/compliance/regulations/changes/chg-1')
      expect(res.status).toBe(200)

      expect(mockPrisma.regulationChange.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'chg-1' },
          include: expect.objectContaining({
            acknowledgements: { where: { userId: 'db-user-comp-1' } },
          }),
        })
      )
      const body = (await res.json()) as { data: { acknowledged: boolean } }
      expect(body.data.acknowledged).toBe(true)
    })

    it('GET /regulations/changes rejects non-integer page and limit query params', async () => {
      const res = await app.request('/api/compliance/regulations/changes?page=1.5&limit=10')
      expect(res.status).toBe(400)

      const res2 = await app.request('/api/compliance/regulations/changes?page=1&limit=10.5')
      expect(res2.status).toBe(400)
    })
  })

  describe('check-eligibility & continuing routes', () => {
    const studentWithNullNames = {
      id: 'user-stu-1',
      clerkId: 'clerk-stu-1',
      firstName: null,
      lastName: null,
      createdAt: new Date('2025-08-20T00:00:00Z'),
      studentProfile: {
        id: 'prof-1',
        studentId: 'STU-100',
        sport: 'Soccer',
        gpa: 3.2,
        creditHours: 6, // intentionally low to prove DegreeProgress/Schedule are queried
        eligibilityStatus: 'PENDING',
      },
    }

    it('POST /check-eligibility requires coreCourses & coreGpa when isIncomingFreshman is true, and uses them when provided', async () => {
      const badRes = await app.request('/api/compliance/check-eligibility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: 'STU-100', isIncomingFreshman: true }),
      })
      expect(badRes.status).toBe(400)

      mockPrisma.user.findFirst.mockResolvedValue(studentWithNullNames)
      mockPrisma.degreeProgress.findMany.mockResolvedValue([])
      mockPrisma.schedule.findFirst.mockResolvedValue(null)
      mockPrisma.complianceRecord.create.mockResolvedValue({ id: 'rec-fresh-1' })
      mockPrisma.studentProfile.update.mockResolvedValue({ id: 'prof-1', eligibilityStatus: 'ELIGIBLE' })

      const okRes = await app.request('/api/compliance/check-eligibility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: 'STU-100',
          isIncomingFreshman: true,
          coreCourses: 16,
          coreGpa: 3.1,
          term: 'Fall 2026',
          academicYear: '2026-2027',
        }),
      })
      expect(okRes.status).toBe(200)
      const body = (await okRes.json()) as {
        data: { studentName: string; eligibility: { isEligible: boolean } }
      }
      expect(body.data.eligibility.isEligible).toBe(true)
      expect(body.data.studentName).toBe('STU-100')
      expect(body.data.studentName).not.toContain('null')
    })

    it('POST /check-eligibility queries DegreeProgress and active Schedule, persists record + eligibilityStatus in $transaction, sets dynamic period & reviewedBy', async () => {
      mockPrisma.user.findFirst.mockResolvedValue(studentWithNullNames)
      mockPrisma.degreeProgress.findMany.mockResolvedValue([
        { credits: 30 },
        { credits: 24 },
      ])
      mockPrisma.schedule.findFirst.mockResolvedValue({ totalCredits: 15 })
      mockPrisma.complianceRecord.create.mockResolvedValue({ id: 'rec-1' })
      mockPrisma.studentProfile.update.mockResolvedValue({ id: 'prof-1', eligibilityStatus: 'ELIGIBLE' })

      const res = await app.request('/api/compliance/check-eligibility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: 'STU-100' }),
      })

      expect(res.status).toBe(200)
      expect(mockPrisma.degreeProgress.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { studentId: 'prof-1', status: 'COMPLETED' },
        })
      )
      expect(mockPrisma.schedule.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            studentId: 'prof-1',
            status: { in: ['ENROLLED', 'APPROVED'] },
          },
        })
      )
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1)
      expect(mockPrisma.complianceRecord.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          studentId: 'prof-1',
          creditHours: 15,
          progressPercent: (54 / 120) * 100,
          isEligible: true,
          reviewedBy: 'clerk_comp_1',
          reviewedAt: expect.any(Date),
        }),
      })
      const createArg = mockPrisma.complianceRecord.create.mock.calls[0][0].data
      expect(createArg.term).not.toBe('CURRENT')
      expect(createArg.academicYear).toMatch(/^\d{4}-\d{4}$/)
      expect(mockPrisma.studentProfile.update).toHaveBeenCalledWith({
        where: { id: 'prof-1' },
        data: { eligibilityStatus: 'ELIGIBLE' },
      })
    })

    it('POST /continuing persists ComplianceRecord + updates eligibilityStatus via $transaction and formats studentName safely', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        ...studentWithNullNames,
        firstName: 'Jordan',
        lastName: null,
        studentProfile: {
          ...studentWithNullNames.studentProfile,
          gpa: 1.4, // ineligible
        },
      })
      mockPrisma.degreeProgress.findMany.mockResolvedValue([{ credits: 12 }])
      mockPrisma.schedule.findFirst.mockResolvedValue({ totalCredits: 12 })
      mockPrisma.complianceRecord.create.mockResolvedValue({ id: 'rec-cont-1' })
      mockPrisma.studentProfile.update.mockResolvedValue({ id: 'prof-1', eligibilityStatus: 'INELIGIBLE' })

      const res = await app.request('/api/compliance/continuing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: 'STU-100',
          term: 'Fall 2026',
          academicYear: '2026-2027',
        }),
      })

      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        data: { studentName: string; complianceRecordId: string; eligibility: { isEligible: boolean } }
      }
      expect(body.data.studentName).toBe('Jordan')
      expect(body.data.eligibility.isEligible).toBe(false)
      expect(body.data.complianceRecordId).toBe('rec-cont-1')
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1)
      expect(mockPrisma.studentProfile.update).toHaveBeenCalledWith({
        where: { id: 'prof-1' },
        data: { eligibilityStatus: 'INELIGIBLE' },
      })
      expect(mockPrisma.complianceRecord.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          term: 'Fall 2026',
          academicYear: '2026-2027',
          reviewedBy: 'clerk_comp_1',
          isEligible: false,
        }),
      })
    })
  })

  describe('status, violations, and audit-log routes', () => {
    it('GET /status/:studentId formats null student names safely without "null null"', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'user-stu-1',
        clerkId: 'clerk-stu-1',
        firstName: null,
        lastName: null,
        studentProfile: {
          id: 'prof-1',
          studentId: 'STU-200',
          sport: 'Track',
          eligibilityStatus: 'ELIGIBLE',
          gpa: 3.5,
          creditHours: 15,
          complianceRecords: [],
        },
      })

      const res = await app.request('/api/compliance/status/STU-200')
      expect(res.status).toBe(200)
      const body = (await res.json()) as { data: { studentName: string } }
      expect(body.data.studentName).toBe('STU-200')
      expect(body.data.studentName).not.toContain('null')
    })

    it('GET /violations/:studentId queries prisma.complianceViolation and reports active/resolved violations + safe name', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'user-stu-1',
        clerkId: 'clerk-stu-1',
        firstName: null,
        lastName: 'Taylor',
        studentProfile: {
          id: 'prof-1',
          studentId: 'STU-300',
          complianceRecords: [],
        },
      })
      mockPrisma.complianceViolation.findMany.mockResolvedValue([
        {
          id: 'viol-1',
          studentId: 'prof-1',
          ruleId: 'rule-1',
          severity: 'HIGH',
          violationType: 'GPA',
          description: 'GPA below threshold',
          status: 'ACTIVE',
          detectedAt: new Date('2026-09-10T00:00:00Z'),
          resolvedAt: null,
          resolution: null,
          resolvedBy: null,
          rule: { ruleCode: 'NCAA-GPA', title: 'Minimum GPA', category: 'GPA', ruleType: 'CONTINUING', version: '2024-2025' },
        },
        {
          id: 'viol-2',
          studentId: 'prof-1',
          ruleId: 'rule-2',
          severity: 'MEDIUM',
          violationType: 'CREDITS',
          description: 'Below full time',
          status: 'RESOLVED',
          detectedAt: new Date('2026-08-25T00:00:00Z'),
          resolvedAt: new Date('2026-08-28T00:00:00Z'),
          resolution: 'Added 3-credit course',
          resolvedBy: 'comp-1',
          rule: { ruleCode: 'NCAA-FT', title: 'Full Time', category: 'CREDITS', ruleType: 'CONTINUING', version: '2024-2025' },
        },
      ])

      const res = await app.request('/api/compliance/violations/STU-300')
      expect(res.status).toBe(200)
      expect(mockPrisma.complianceViolation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { studentId: 'prof-1' },
        })
      )
      const body = (await res.json()) as {
        data: {
          studentName: string
          totalViolations: number
          activeViolations: number
          resolvedViolations: number
          violations: Array<{ id: string; status: string }>
        }
      }
      expect(body.data.studentName).toBe('Taylor')
      expect(body.data.totalViolations).toBe(2)
      expect(body.data.activeViolations).toBe(1)
      expect(body.data.resolvedViolations).toBe(1)
      expect(body.data.violations.map((v) => v.status)).toEqual(['ACTIVE', 'RESOLVED'])
    })

    it('GET /audit-log/:studentId includes term, academicYear, notes, reviewedBy, and reviewedAt', async () => {
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'user-stu-1',
        clerkId: 'clerk-stu-1',
        firstName: 'Alex',
        lastName: 'Morgan',
        studentProfile: {
          id: 'prof-1',
          studentId: 'STU-400',
        },
      })
      mockPrisma.complianceRecord.count.mockResolvedValue(1)
      mockPrisma.complianceRecord.findMany.mockResolvedValue([
        {
          id: 'rec-audit-1',
          createdAt: new Date('2026-09-15T12:00:00Z'),
          isEligible: true,
          termGpa: 3.4,
          cumulativeGpa: 3.3,
          creditHours: 15,
          progressPercent: 50,
          violations: null,
          ruleVersion: '2024-2025',
          term: 'Fall 2026',
          academicYear: '2026-2027',
          notes: 'Verified transcript',
          reviewedBy: 'comp-officer-1',
          reviewedAt: new Date('2026-09-15T12:05:00Z'),
        },
      ])

      const res = await app.request('/api/compliance/audit-log/STU-400')
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        data: Array<{
          term: string
          academicYear: string
          notes: string
          reviewedBy: string
          reviewedAt: string
        }>
      }
      expect(body.data[0]).toEqual(
        expect.objectContaining({
          term: 'Fall 2026',
          academicYear: '2026-2027',
          notes: 'Verified transcript',
          reviewedBy: 'comp-officer-1',
          reviewedAt: '2026-09-15T12:05:00.000Z',
        })
      )
    })
  })
})
