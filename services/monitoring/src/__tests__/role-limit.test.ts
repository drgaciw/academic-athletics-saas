import { verifyToken } from '@clerk/backend'
import { prisma } from '@aah/database'

jest.mock('@clerk/backend', () => ({ verifyToken: jest.fn() }))
jest.mock('@aah/database', () => ({ prisma: { user: { findUnique: jest.fn() } } }))
jest.mock('../services/performanceTracker', () => ({
  getPerformanceMetrics: jest.fn().mockResolvedValue([]),
}))
jest.mock('../services/progressReport', () => ({}))
jest.mock('../services/interventionService', () => ({}))
jest.mock('../services/alertEngine', () => ({}))
jest.mock('../services/analyticsService', () => ({}))

import { getPerformanceMetrics } from '../services/performanceTracker'
import app from '../index'

const PUSHER_AUTH = 'POST /api/monitoring/pusher/auth'
const findUser = prisma.user.findUnique as jest.Mock

/** Sign in as someone whose database role and token role may differ. */
function signIn(databaseRole: string | null, tokenRole?: string) {
  ;(verifyToken as jest.Mock).mockResolvedValue({
    sub: 'clerk-caller',
    metadata: tokenRole ? { userId: 'caller', role: tokenRole } : undefined,
  })
  findUser.mockImplementation(async ({ where }) =>
    databaseRole && where.clerkId === 'clerk-caller' ? { role: databaseRole } : null
  )
}

function call(method: string, path: string, body = '{}') {
  return app.request(path, {
    method,
    headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' },
    ...(method === 'GET' ? {} : { body }),
  })
}

// Read from the app itself, so a route added later is covered automatically.
const routes = [
  ...new Set(
    app.routes
      .filter((r) => r.method !== 'ALL' && r.path.startsWith('/api/'))
      .map((r) => `${r.method} ${r.path.replace(/:\w+/g, 'x')}`)
  ),
].filter((route) => route !== PUSHER_AUTH)

beforeEach(() => {
  jest.clearAllMocks()
  process.env.CLERK_SECRET_KEY = 'sk_test_placeholder'
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('monitoring role limit', () => {
  const metrics = '/api/monitoring/performance/S-1'

  it('finds the routes to check', () => {
    expect(routes.length).toBeGreaterThan(20)
    expect(routes).toContain('GET /api/monitoring/performance/x')
  })

  it.each(routes)('returns 403 to a student: %s', async (route) => {
    signIn('STUDENT')
    const [method, path] = route.split(' ')
    expect((await call(method, path)).status).toBe(403)
  })

  it.each(['STUDENT', 'COACH', 'FACULTY', 'STAFF'])('returns 403 to %s', async (role) => {
    signIn(role, role)
    expect((await call('GET', metrics)).status).toBe(403)
    expect(getPerformanceMetrics).not.toHaveBeenCalled()
  })

  it.each(['ADMIN', 'COMPLIANCE'])('lets %s through without a role in the token', async (role) => {
    signIn(role)
    expect((await call('GET', metrics)).status).toBe(200)
    expect(getPerformanceMetrics).toHaveBeenCalledTimes(1)
  })

  it.each(['STUDENT', null])(
    'ignores an admin role in the token when the database says %s',
    async (databaseRole) => {
      signIn(databaseRole, 'ADMIN')
      expect((await call('GET', metrics)).status).toBe(403)
    }
  )

  it('denies access when the role lookup fails', async () => {
    signIn('ADMIN')
    findUser.mockRejectedValue(new Error('database down'))
    expect((await call('GET', metrics)).status).toBe(500)
    expect(getPerformanceMetrics).not.toHaveBeenCalled()
  })

  it('leaves Pusher channel sign-in to its own per-channel check', async () => {
    signIn('STUDENT')
    const auth = (channel_name: string) =>
      call(
        'POST',
        '/api/monitoring/pusher/auth',
        JSON.stringify({ socket_id: '1.2', channel_name })
      )

    // 503: allowed, but Pusher is not configured in tests.
    expect((await auth('private-student-clerk-caller')).status).toBe(503)
    expect((await auth('private-student-other')).status).toBe(403)
  })
})
