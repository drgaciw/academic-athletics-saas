jest.mock('@clerk/backend', () => ({
  verifyToken: jest.fn(),
}))

jest.mock('pdfkit', () => jest.fn())
jest.mock('@vercel/blob', () => ({ put: jest.fn() }))

jest.mock('@aah/database', () => ({
  prisma: {
    calendarEvent: { create: jest.fn() },
    user: { findUnique: jest.fn() },
  },
}))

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

describe('Integration service security, auth, CORS, rate-limiting & error handling', () => {
  const savedEnv = { ...process.env }

  beforeEach(() => {
    jest.clearAllMocks()
    process.env.CLERK_SECRET_KEY = 'sk_test_placeholder'
    process.env.ALLOWED_ORIGINS = ' *, https://app.example.com '
    process.env.NODE_ENV = 'test'
  })

  afterAll(() => {
    process.env = savedEnv
  })

  async function loadApp() {
    jest.resetModules()
    const mod = await import('../index')
    return mod.default
  }

  it('keeps GET /health public (200) with security headers and compact JSON outside development', async () => {
    const app = await loadApp()
    const res = await app.request('/health')
    expect(res.status).toBe(200)
    assertSecurityHeaders(res, false)

    const raw = await res.text()
    expect(raw).not.toContain('\n  ')
  })

  it('rejects unauthenticated requests to /api/integration/* with 401 MISSING_TOKEN and security headers', async () => {
    const app = await loadApp()

    const endpoints = [
      { path: '/api/integration/email/send', method: 'POST' },
      { path: '/api/integration/lms/sync', method: 'POST' },
      { path: '/api/integration/sis/import', method: 'POST' },
      { path: '/api/integration/calendar/sync', method: 'POST' },
      { path: '/api/integration/transcript/request', method: 'POST' },
      { path: '/api/integration/reminders', method: 'POST' },
    ]

    for (const ep of endpoints) {
      const res = await app.request(ep.path, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      expect(res.status).toBe(401)
      assertSecurityHeaders(res, true)
      const body = (await res.json()) as { error?: { code?: string } }
      expect(body.error?.code).toBe('MISSING_TOKEN')
    }
  })

  it('hardens CORS: strips wildcard *, trims origins, rejects untrusted origins, allows allowlisted origin with credentials', async () => {
    const app = await loadApp()

    const evilRes = await app.request('/health', {
      headers: { Origin: 'https://evil.example.com' },
    })
    expect(evilRes.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const okRes = await app.request('/health', {
      headers: { Origin: 'https://app.example.com' },
    })
    expect(okRes.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example.com')
    expect(okRes.headers.get('Access-Control-Allow-Credentials')).toBe('true')
  })

  it('returns 400 INVALID_JSON with zero stack trace on malformed JSON when authenticated, and applies authenticated rate limits', async () => {
    process.env.NODE_ENV = 'development'
    const app = await loadApp()
    const clerk = await import('@clerk/backend')
    ;(clerk.verifyToken as jest.Mock).mockResolvedValue({
      sub: 'clerk_user_1',
      email: 'staff@example.com',
      metadata: { userId: 'user-1', role: 'ADMIN' },
    })
    const db = await import('@aah/database')
    ;(db.prisma.user.findUnique as jest.Mock).mockResolvedValue({ role: 'ADMIN' })

    const res = await app.request('/api/integration/email/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token',
      },
      body: '{"to": bad-json',
    })

    expect(res.status).toBe(400)
    assertSecurityHeaders(res, true)
    expect(res.headers.get('X-RateLimit-Limit')).toBe('1000')

    const text = await res.text()
    expect(text).not.toContain('at ')
    const body = JSON.parse(text) as { error?: { code?: string; details?: unknown } }
    expect(body.error?.code).toBe('INVALID_JSON')
    expect(body.error?.details).toBeUndefined()
  })

  it('includes security headers on 404 responses', async () => {
    const app = await loadApp()
    const res = await app.request('/does-not-exist')
    expect(res.status).toBe(404)
    assertSecurityHeaders(res, false)
  })
})
