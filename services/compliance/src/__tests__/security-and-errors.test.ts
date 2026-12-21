jest.mock('@clerk/backend', () => ({
  verifyToken: jest.fn(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    user: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    complianceRecord: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    regulationChange: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  },
}))

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const assertSecurityHeaders = (res: Response, isApi = false) => {
  expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
  expect(res.headers.get('X-Frame-Options')).toBe('DENY')
  expect(res.headers.get('Referrer-Policy')).toBeTruthy()
  expect(res.headers.get('Permissions-Policy')).toBeTruthy()
  expect(res.headers.get('Content-Security-Policy')).toBe(
    "default-src 'none'; frame-ancestors 'none'"
  )
  if (isApi) {
    expect(res.headers.get('Cache-Control')).toContain('no-store')
  }
}

describe('Compliance service security & error-handling invariants', () => {
  const savedEnv = { ...process.env }

  beforeEach(() => {
    jest.clearAllMocks()
    process.env.DATABASE_URL = 'postgresql://localhost:5432/aah'
    process.env.CLERK_SECRET_KEY = 'sk_test_placeholder'
    process.env.JWT_SECRET = 'a'.repeat(32)
    process.env.ENCRYPTION_KEY = 'b'.repeat(32)
    process.env.ALLOWED_ORIGINS = ' *, https://compliance.example.com '
    process.env.CORS_CREDENTIALS = 'true'
    process.env.NODE_ENV = 'test'
  })

  afterAll(() => {
    process.env = savedEnv
  })

  it('uses createErrorHandler, timingSafeEqual, fail-closed cron secret, and shouldStartNodeServer in index.ts', () => {
    const src = readFileSync(resolve(__dirname, '../index.ts'), 'utf8')
    expect(src).toContain('createErrorHandler')
    expect(src).toContain('timingSafeEqual')
    expect(src).toContain('shouldStartNodeServer')
    expect(src).not.toContain('env.REGULATION_CRON_SECRET === undefined')
    expect(src).not.toContain("env.REGULATION_CRON_SECRET === ''")
  })

  it.each(['status.ts', 'violations.ts', 'audit-log.ts'])(
    'enforces student-record ownership check in routes/%s to prevent IDOR',
    (file) => {
      const src = readFileSync(resolve(__dirname, '../routes', file), 'utf8')
      expect(src).toContain('assertCanReadStudentCompliance')
    }
  )

  it('applies security headers, strips wildcard * from CORS, and runs rateLimitMiddleware after requireAuth on /api/*', async () => {
    jest.resetModules()
    const { default: server } = await import('../index')

    const health = await server.fetch(
      new Request('http://localhost/health', {
        headers: { Origin: 'https://compliance.example.com' },
      })
    )
    expect(health.status).toBe(200)
    assertSecurityHeaders(health, false)
    expect(health.headers.get('Access-Control-Allow-Origin')).toBe('https://compliance.example.com')

    const evil = await server.fetch(
      new Request('http://localhost/health', {
        headers: { Origin: 'https://evil.example.com' },
      })
    )
    expect(evil.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const unauth = await server.fetch(new Request('http://localhost/api/compliance/status/stu-1'))
    expect(unauth.status).toBe(401)
    assertSecurityHeaders(unauth, true)

    const clerk = await import('@clerk/backend')
    ;(clerk.verifyToken as jest.Mock).mockResolvedValue({
      sub: 'clerk_admin_1',
      email: 'admin@example.com',
      metadata: { userId: 'admin-1', role: 'ADMIN' },
    })

    const authed = await server.fetch(
      new Request('http://localhost/api/compliance/status/stu-missing', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )
    assertSecurityHeaders(authed, true)
    expect(authed.headers.get('X-RateLimit-Limit')).toBe('1000')
  })
})
