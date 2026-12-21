const user = (id: string, role: string, studentId?: string) => ({
  id,
  clerkId: `clerk-${id}`,
  role,
  studentProfile: studentId ? { studentId } : null,
})

const users = [
  user('student-a', 'STUDENT', 'S-A'),
  user('student-b', 'STUDENT', 'S-B'),
  ...['ADMIN', 'COMPLIANCE', 'COACH', 'FACULTY', 'STAFF'].map((role) => user(role, role)),
]

const mockFindUnique = jest.fn()
const mockPredictRisk = jest.fn()
const mockRecommendCourses = jest.fn()

jest.mock('@aah/database', () => ({
  prisma: { user: { findUnique: (args: unknown) => mockFindUnique(args) } },
}))
jest.mock('../../services/predictiveAnalytics', () => ({
  predictiveAnalytics: { predictRisk: (...args: unknown[]) => mockPredictRisk(...args) },
}))
jest.mock('../../services/advisingAgent', () => ({
  advisingAgent: { recommendCourses: (...args: unknown[]) => mockRecommendCourses(...args) },
}))

import { Hono } from 'hono'
import { predictRouter } from '../predict'
import { advisingRouter } from '../advising'

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  mockFindUnique.mockImplementation(
    async ({ where }: any) => users.find((u) => u.clerkId === where.clerkId) ?? null
  )
  mockPredictRisk.mockResolvedValue({ overallRisk: 'low' })
  mockRecommendCourses.mockResolvedValue({ courses: [] })
})

describe.each([
  ['POST /predict/risk', predictRouter, '/risk', mockPredictRisk],
  ['POST /advising/recommend', advisingRouter, '/recommend', mockRecommendCourses],
] as const)('%s', (_name, router, path, mockService) => {
  // Stands in for requireAuth(), which puts the verified user on the context.
  const post = (studentId: string, clerkId?: string, role?: string, headers = {}) => {
    const app = new Hono<{ Variables: { user: any } }>()
    app.use('*', async (c, next) => {
      if (clerkId) c.set('user', { clerkId, role })
      await next()
    })
    app.route('/', router)
    return app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ studentId, term: 'Fall' }),
    })
  }

  it('lets a student use their own id', async () => {
    expect((await post('S-A', 'clerk-student-a')).status).toBe(200)
    expect(mockService).toHaveBeenCalledTimes(1)
  })

  it.each([undefined, 'STUDENT_ATHLETE', 'ADMIN'])(
    "returns 403 for another student's id (token role: %s)",
    async (role) => {
      expect((await post('S-B', 'clerk-student-a', role)).status).toBe(403)
      expect(mockService).not.toHaveBeenCalled()
    }
  )

  it('ignores identity headers sent by the caller', async () => {
    const spoofed = { 'X-User-Id': 'clerk-ADMIN', 'X-User-Role': 'ADMIN' }

    expect((await post('S-B', 'clerk-student-a', undefined, spoofed)).status).toBe(403)
    expect((await post('S-B', undefined, undefined, spoofed)).status).toBe(401)
    expect(mockService).not.toHaveBeenCalled()
  })

  it.each(['ADMIN', 'COMPLIANCE', 'COACH', 'FACULTY', 'STAFF'])('lets %s use any id', async (role) => {
    expect((await post('S-A', `clerk-${role}`)).status).toBe(200)
  })

  it('returns 401 without a verified user', async () => {
    expect((await post('S-A')).status).toBe(401)
    expect(mockService).not.toHaveBeenCalled()
  })

  it('returns 403 for an unknown user', async () => {
    expect((await post('S-A', 'clerk-unknown')).status).toBe(403)
    expect(mockService).not.toHaveBeenCalled()
  })

  it('denies access when the lookup fails', async () => {
    mockFindUnique.mockRejectedValue(new Error('database down'))

    expect((await post('S-A', 'clerk-student-a')).status).toBe(500)
    expect(mockService).not.toHaveBeenCalled()
  })
})
