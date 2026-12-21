import { verifyToken } from '@clerk/backend'
import { prisma } from '@aah/database'

jest.mock('@clerk/backend', () => ({ verifyToken: jest.fn() }))
jest.mock('pdfkit', () => jest.fn())
jest.mock('@vercel/blob', () => ({ put: jest.fn() }))
jest.mock('@aah/database', () => ({ prisma: { user: { findUnique: jest.fn() } } }))

import app from '../index'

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
]

beforeEach(() => {
  jest.clearAllMocks()
  process.env.CLERK_SECRET_KEY = 'sk_test_placeholder'
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('integration role limit', () => {
  const sendEmail = '/api/integration/email/send'

  it('finds the routes to check', () => {
    expect(routes.length).toBeGreaterThan(20)
    expect(routes).toContain('POST /api/integration/email/send')
  })

  it.each(routes)('returns 403 to a student: %s', async (route) => {
    signIn('STUDENT')
    const [method, path] = route.split(' ')
    expect((await call(method, path)).status).toBe(403)
  })

  it.each(['STUDENT', 'COACH', 'FACULTY', 'STAFF'])('returns 403 to %s', async (role) => {
    signIn(role, role)
    expect((await call('POST', sendEmail)).status).toBe(403)
  })

  // 400: past the role limit, then stopped because the body is empty.
  it.each(['ADMIN', 'COMPLIANCE'])('lets %s through without a role in the token', async (role) => {
    signIn(role)
    expect((await call('POST', sendEmail)).status).toBe(400)
  })

  it.each(['STUDENT', null])(
    'ignores an admin role in the token when the database says %s',
    async (databaseRole) => {
      signIn(databaseRole, 'ADMIN')
      expect((await call('POST', sendEmail)).status).toBe(403)
    }
  )

  it('denies access when the role lookup fails', async () => {
    signIn('ADMIN')
    findUser.mockRejectedValue(new Error('database down'))
    expect((await call('POST', sendEmail)).status).toBe(500)
  })
})
