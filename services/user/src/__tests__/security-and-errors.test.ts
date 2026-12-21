jest.mock('@clerk/backend', () => ({
  verifyToken: jest.fn(),
}))

jest.mock('@clerk/backend/webhooks', () => ({
  verifyWebhook: jest.fn(),
}))

jest.mock('@aah/database', () => ({
  UserRole: {
    STUDENT: 'STUDENT',
    ADMIN: 'ADMIN',
    COACH: 'COACH',
    FACULTY: 'FACULTY',
    STAFF: 'STAFF',
    COMPLIANCE: 'COMPLIANCE',
  },
  prisma: {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
    studentProfile: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
  },
}))

const baseEnv = {
  DATABASE_URL: 'postgresql://localhost:5432/aah',
  CLERK_SECRET_KEY: 'sk_test_placeholder',
  JWT_SECRET: 'a'.repeat(32),
  ENCRYPTION_KEY: 'b'.repeat(32),
  CLERK_WEBHOOK_SECRET: 'whsec_dGVzdF9zZWNyZXQ=',
  ALLOWED_ORIGINS: ' *, https://user.example.com ',
  CORS_CREDENTIALS: 'true',
  NODE_ENV: 'test',
}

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

describe('User service security, unified error handling & rate-limit ordering', () => {
  const savedEnv = { ...process.env }

  beforeEach(() => {
    jest.clearAllMocks()
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    Object.assign(process.env, baseEnv)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  afterAll(() => {
    process.env = savedEnv
  })

  async function loadApp() {
    jest.resetModules()
    const mod = await import('../index')
    return mod.default
  }

  it('serves /health with security headers and strips wildcard * from CORS', async () => {
    const server = await loadApp()

    const health = await server.fetch(
      new Request('http://localhost/health', {
        headers: { Origin: 'https://user.example.com' },
      })
    )
    expect(health.status).toBe(200)
    assertSecurityHeaders(health, false)
    expect(health.headers.get('Access-Control-Allow-Origin')).toBe('https://user.example.com')

    const evil = await server.fetch(
      new Request('http://localhost/health', {
        headers: { Origin: 'https://evil.example.com' },
      })
    )
    expect(evil.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('allows POST /api/user/sync-clerk without Bearer JWT and returns 401 (not 500) on invalid Svix signature', async () => {
    const server = await loadApp()
    const webhooks = await import('@clerk/backend/webhooks')
    ;(webhooks.verifyWebhook as jest.Mock).mockRejectedValue(new Error('invalid signature'))

    const res = await server.fetch(
      new Request('http://localhost/api/user/sync-clerk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'user.created', data: {} }),
      })
    )

    expect(res.status).toBe(401)
    assertSecurityHeaders(res, true)
  })

  it('returns 404 (not 500) for missing profile via createErrorHandler and applies post-auth rate limits', async () => {
    const server = await loadApp()
    const clerk = await import('@clerk/backend')
    ;(clerk.verifyToken as jest.Mock).mockResolvedValue({
      sub: 'clerk_admin_1',
      email: 'admin@example.com',
      metadata: { userId: 'admin-1', role: 'ADMIN' },
    })
    const db = await import('@aah/database')
    // The caller exists as an admin; the requested profile does not.
    ;(db.prisma.user.findUnique as jest.Mock).mockImplementation(async ({ where }) =>
      where.clerkId === 'clerk_admin_1' ? { id: 'admin-1', role: 'ADMIN' } : null
    )

    const res = await server.fetch(
      new Request('http://localhost/api/user/profile/nonexistent', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )

    expect(res.status).toBe(404)
    assertSecurityHeaders(res, true)
    expect(res.headers.get('X-RateLimit-Limit')).toBe('1000')
  })
})
