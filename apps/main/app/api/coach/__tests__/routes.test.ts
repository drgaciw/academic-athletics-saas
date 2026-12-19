import { NextRequest } from 'next/server'

const mockAuth = jest.fn()
const mockUserFindUnique = jest.fn()
const mockRegChangeFindMany = jest.fn()
const mockGetCoachDashboardData = jest.fn()
const mockGetCoachStudentDetail = jest.fn()
const mockValidateAuth = jest.fn()

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    },
    regulationChange: {
      findMany: (...args: unknown[]) => mockRegChangeFindMany(...args),
    },
  },
}))

jest.mock('@/lib/coach/queries', () => ({
  getCoachDashboardData: (...args: unknown[]) => mockGetCoachDashboardData(...args),
  getCoachStudentDetail: (...args: unknown[]) => mockGetCoachStudentDetail(...args),
  normalizeCoachStatus: (status: string | null | undefined) =>
    String(status ?? 'PENDING').trim().toUpperCase().replace(/[\s-]+/g, '_'),
}))

jest.mock('@/lib/middleware/authentication', () => ({
  AuthenticationError: class AuthenticationError extends Error {
    statusCode: number
    constructor(message: string, statusCode = 401) {
      super(message)
      this.statusCode = statusCode
    }
  },
  validateAuth: (...args: unknown[]) => mockValidateAuth(...args),
  validateOptionalAuth: jest.fn(),
}))

jest.mock('@/lib/middleware/rateLimit', () => ({
  checkRateLimit: jest.fn().mockResolvedValue(undefined),
  addRateLimitHeaders: jest.fn(),
}))

jest.mock('@/lib/middleware/logging', () => ({
  logRequest: jest.fn(),
  logResponse: jest.fn(),
  createTimer: () => () => 1,
}))

import { GET as getDashboard } from '../dashboard/route'
import { GET as getStudents } from '../students/route'
import { GET as getStudentDetail } from '../students/[studentId]/route'
import { GET as getUpdates } from '../updates/route'
import { GET as catchAllGet, OPTIONS as catchAllOptions } from '../[...path]/route'
import { UserRole } from '@/lib/types/services'

describe('Coach Prisma-backed API routes', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockAuth.mockResolvedValue({ userId: 'clerk_coach_1' })
    mockUserFindUnique.mockResolvedValue({ id: 'u-coach-1', role: 'COACH' })
  })

  describe('GET /api/coach/dashboard', () => {
    it('returns 401 when unauthenticated', async () => {
      mockAuth.mockResolvedValue({ userId: null })
      const res = await getDashboard()
      expect(res.status).toBe(401)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    })

    it('returns 403 for STUDENT role', async () => {
      mockUserFindUnique.mockResolvedValue({ id: 'u-s1', role: 'STUDENT' })
      const res = await getDashboard()
      expect(res.status).toBe(403)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(mockGetCoachDashboardData).not.toHaveBeenCalled()
    })

    it('returns coach dashboard data with Cache-Control: no-store for COACH', async () => {
      const payload = {
        hasProfile: true,
        sport: 'Soccer',
        totalStudents: 1,
        eligibleCount: 1,
        atRiskCount: 0,
        ineligibleCount: 0,
        pendingCount: 0,
        averageGpa: 3.5,
        eligibilityRate: 100,
        activeAlerts: 0,
        criticalAlerts: 0,
        highAlerts: 0,
        students: [],
      }
      mockGetCoachDashboardData.mockResolvedValue(payload)

      const res = await getDashboard()
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(await res.json()).toEqual(payload)
      expect(mockGetCoachDashboardData).toHaveBeenCalledWith('clerk_coach_1')
    })

    it('allows ADMIN and STAFF roles to access route after Prisma role verification', async () => {
      mockUserFindUnique.mockResolvedValue({ id: 'u-admin-1', role: 'ADMIN' })
      mockGetCoachDashboardData.mockResolvedValue(null)

      const res = await getDashboard()
      expect(res.status).toBe(404)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    })
  })

  describe('GET /api/coach/students', () => {
    it('filters roster by status and search and handles offset=0 and limit', async () => {
      mockGetCoachDashboardData.mockResolvedValue({
        hasProfile: true,
        sport: 'Soccer',
        totalStudents: 3,
        eligibleCount: 2,
        atRiskCount: 1,
        ineligibleCount: 0,
        pendingCount: 0,
        averageGpa: 3.2,
        eligibilityRate: 66.7,
        activeAlerts: 1,
        criticalAlerts: 0,
        highAlerts: 0,
        students: [
          {
            id: '1',
            studentId: 'SA001',
            name: 'Jordan Fields',
            sport: 'Soccer',
            team: "Men's",
            gpa: 3.6,
            creditHours: 60,
            eligibilityStatus: 'ELIGIBLE',
            alertCount: 0,
          },
          {
            id: '2',
            studentId: 'SA002',
            name: 'Alex Rivera',
            sport: 'Soccer',
            team: "Men's",
            gpa: 2.3,
            creditHours: 30,
            eligibilityStatus: 'at-risk',
            alertCount: 1,
          },
          {
            id: '3',
            studentId: 'SA003',
            name: 'Jordan Brooks',
            sport: 'Soccer',
            team: "Men's",
            gpa: 3.4,
            creditHours: 45,
            eligibilityStatus: 'ELIGIBLE',
            alertCount: 0,
          },
        ],
      })

      const req = new NextRequest(
        'http://localhost:3000/api/coach/students?status=eligible&search=jordan&limit=1&offset=0'
      )
      const res = await getStudents(req)
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      const body = await res.json()
      expect(body.total).toBe(2)
      expect(body.offset).toBe(0)
      expect(body.limit).toBe(1)
      expect(body.students).toHaveLength(1)
      expect(body.students[0].studentId).toBe('SA001')
    })
  })

  describe('GET /api/coach/students/[studentId]', () => {
    it('returns student detail for in-scope athlete', async () => {
      const detail = { id: 'sp-1', studentId: 'SA001', name: 'Jordan Fields' }
      mockGetCoachStudentDetail.mockResolvedValue(detail)

      const res = await getStudentDetail(
        new NextRequest('http://localhost:3000/api/coach/students/SA001'),
        { params: Promise.resolve({ studentId: 'SA001' }) }
      )
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(await res.json()).toEqual(detail)
    })

    it('returns 404 when student is missing or out-of-scope', async () => {
      mockGetCoachStudentDetail.mockResolvedValue(null)

      const res = await getStudentDetail(
        new NextRequest('http://localhost:3000/api/coach/students/BB999'),
        { params: Promise.resolve({ studentId: 'BB999' }) }
      )
      expect(res.status).toBe(404)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    })
  })

  describe('GET /api/coach/updates', () => {
    it('returns coach-visible RegulationChange records with Cache-Control: no-store', async () => {
      const detectedAt = new Date('2026-04-10T00:00:00.000Z')
      mockRegChangeFindMany.mockResolvedValue([
        {
          id: 'rc-1',
          title: 'NCAA GPA Update',
          summary: 'Summary text',
          severity: 'HIGH',
          detectedAt,
          evidenceUrl: 'https://ncaa.org/rule',
          source: { name: 'NCAA Feed', sourceType: 'NCAA' },
        },
      ])

      const req = new NextRequest(
        'http://localhost:3000/api/coach/updates?sourceType=NCAA&severity=HIGH'
      )
      const res = await getUpdates(req)
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      const body = await res.json()
      expect(body.updates).toHaveLength(1)
      expect(body.updates[0]).toMatchObject({
        id: 'rc-1',
        title: 'NCAA GPA Update',
        severity: 'HIGH',
        sourceType: 'NCAA',
        sourceName: 'NCAA Feed',
        detectedAt: detectedAt.toISOString(),
      })
    })
  })

  describe('Catch-all /api/coach/[...path]', () => {
    it('returns 404 NOT_FOUND with Cache-Control: no-store instead of proxying to port 3008', async () => {
      mockValidateAuth.mockResolvedValue({
        userId: 'coach-1',
        clerkId: 'clerk_coach_1',
        role: UserRole.COACH,
        correlationId: 'corr-1',
        timestamp: new Date(),
      })

      const req = new NextRequest('http://localhost:3000/api/coach/unknown/route')
      const res = await catchAllGet(req, {
        params: Promise.resolve({ path: ['unknown', 'route'] }),
      })

      expect(res.status).toBe(404)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(await res.json()).toEqual({
        error: {
          code: 'NOT_FOUND',
          message: 'Coach endpoint not found',
        },
      })
    })

    it('uses handleCorsPreFlight in OPTIONS', async () => {
      const req = new NextRequest('http://localhost:3000/api/coach/unknown', {
        method: 'OPTIONS',
        headers: { origin: 'http://localhost:3000' },
      })
      const res = await catchAllOptions(req)
      expect(res.status).toBe(204)
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:3000')
      expect(res.headers.get('Vary')).toContain('Origin')
    })
  })
})
