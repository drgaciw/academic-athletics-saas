jest.mock('@clerk/backend', () => ({
  verifyToken: jest.fn(),
}))

const baseEnv = {
  DATABASE_URL: 'postgresql://localhost:5432/aah',
  CLERK_SECRET_KEY: 'sk_test_placeholder',
  JWT_SECRET: 'a'.repeat(32),
  ENCRYPTION_KEY: 'b'.repeat(32),
  AI_SERVICE_URL: 'http://localhost:3007',
  ALLOWED_ORIGINS: ' *, https://advising.example.com ',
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

describe('Advising service security, IDOR guard, unified errors & rate-limit ordering', () => {
  const savedEnv = { ...process.env }

  beforeEach(() => {
    jest.clearAllMocks()
    Object.assign(process.env, baseEnv)
  })

  afterAll(() => {
    process.env = savedEnv
  })

  async function loadApp() {
    jest.resetModules()
    const mod = await import('../index')
    return mod.default
  }

  async function mockAuth(role: string, userId: string) {
    const clerk = await import('@clerk/backend')
    ;(clerk.verifyToken as jest.Mock).mockResolvedValue({
      sub: `clerk_${userId}`,
      email: `${userId}@example.com`,
      metadata: { userId, role },
    })
  }

  it('serves /health with security headers and strips wildcard * from CORS', async () => {
    const server = await loadApp()

    const health = await server.fetch(
      new Request('http://localhost/health', {
        headers: { Origin: 'https://advising.example.com' },
      })
    )
    expect(health.status).toBe(200)
    assertSecurityHeaders(health, false)
    expect(health.headers.get('Access-Control-Allow-Origin')).toBe('https://advising.example.com')

    const evil = await server.fetch(
      new Request('http://localhost/health', {
        headers: { Origin: 'https://evil.example.com' },
      })
    )
    expect(evil.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('blocks STUDENT_ATHLETE from reading or mutating another student advising records (403 IDOR guard) while allowing own records', async () => {
    const server = await loadApp()
    await mockAuth('STUDENT_ATHLETE', 'stu-1')

    // Own conflicts & degree progress -> 200
    const ownConflicts = await server.fetch(
      new Request('http://localhost/api/advising/conflicts/stu-1', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )
    expect(ownConflicts.status).toBe(200)
    assertSecurityHeaders(ownConflicts, true)
    expect(ownConflicts.headers.get('X-RateLimit-Limit')).toBe('200')

    const ownProgress = await server.fetch(
      new Request('http://localhost/api/advising/degree-progress/stu-1', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )
    expect(ownProgress.status).toBe(200)

    // Another student -> 403 across all advising routes
    const otherConflicts = await server.fetch(
      new Request('http://localhost/api/advising/conflicts/stu-2', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )
    expect(otherConflicts.status).toBe(403)
    assertSecurityHeaders(otherConflicts, true)

    const otherProgress = await server.fetch(
      new Request('http://localhost/api/advising/degree-progress/stu-2', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )
    expect(otherProgress.status).toBe(403)

    const otherSchedule = await server.fetch(
      new Request('http://localhost/api/advising/schedule', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-token',
        },
        body: JSON.stringify({ studentId: 'stu-2', courseIds: ['CS101'] }),
      })
    )
    expect(otherSchedule.status).toBe(403)

    const otherRecommend = await server.fetch(
      new Request('http://localhost/api/advising/recommend', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-token',
        },
        body: JSON.stringify({ studentId: 'stu-2' }),
      })
    )
    expect(otherRecommend.status).toBe(403)

    const otherValidate = await server.fetch(
      new Request('http://localhost/api/advising/validate-schedule', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-token',
        },
        body: JSON.stringify({
          studentId: 'stu-2',
          schedule: [{ courseId: 'CS101', sectionId: '001' }],
        }),
      })
    )
    expect(otherValidate.status).toBe(403)
  })

  it('allows ADMIN/COACH to view any student advising records with post-auth rate-limit tier and returns 400 on malformed JSON', async () => {
    const server = await loadApp()
    await mockAuth('ADMIN', 'admin-1')

    const res = await server.fetch(
      new Request('http://localhost/api/advising/conflicts/stu-99', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('X-RateLimit-Limit')).toBe('1000')

    const malformed = await server.fetch(
      new Request('http://localhost/api/advising/schedule', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-token',
        },
        body: '{malformed',
      })
    )
    expect(malformed.status).toBe(400)
    assertSecurityHeaders(malformed, true)
  })
})
