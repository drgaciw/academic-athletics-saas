jest.mock('@clerk/backend', () => ({
  verifyToken: jest.fn(),
}))

const mockFindUser = jest.fn()

jest.mock('@aah/database', () => ({
  prisma: { user: { findUnique: (...args: unknown[]) => mockFindUser(...args) } },
}))

const mockGetUnreviewedReports = jest.fn()
const mockGetProgressReport = jest.fn()
const mockGetInterventionStats = jest.fn()
const mockGetInterventionPlan = jest.fn()

jest.mock('../services/progressReport', () => ({
  submitProgressReport: jest.fn(),
  getProgressReports: jest.fn(),
  getProgressReport: (...args: unknown[]) => mockGetProgressReport(...args),
  reviewProgressReport: jest.fn(),
  getReportsByInstructor: jest.fn(),
  getUnreviewedReports: (...args: unknown[]) => mockGetUnreviewedReports(...args),
  getReportSummary: jest.fn(),
}))

jest.mock('../services/interventionService', () => ({
  createInterventionPlan: jest.fn(),
  activateInterventionPlan: jest.fn(),
  getInterventionPlans: jest.fn(),
  getInterventionPlan: (...args: unknown[]) => mockGetInterventionPlan(...args),
  updateInterventionPlan: jest.fn(),
  completeInterventionPlan: jest.fn(),
  cancelInterventionPlan: jest.fn(),
  getInterventionsByAssignee: jest.fn(),
  getInterventionStats: (...args: unknown[]) => mockGetInterventionStats(...args),
  updateInterventionGoal: jest.fn(),
}))

jest.mock('../services/alertEngine', () => ({
  generateAlertsForStudent: jest.fn(),
  createAlert: jest.fn(),
  getActiveAlerts: jest.fn().mockResolvedValue([]),
  acknowledgeAlert: jest.fn(),
  resolveAlert: jest.fn(),
  dismissAlert: jest.fn(),
}))

jest.mock('../services/performanceTracker', () => ({
  getPerformanceMetrics: jest.fn().mockResolvedValue([]),
  getPerformanceHistory: jest.fn().mockResolvedValue([]),
  recordPerformanceMetric: jest.fn(),
}))

jest.mock('../services/analyticsService', () => ({
  getTeamAnalytics: jest.fn(),
  getStudentComparison: jest.fn(),
  getTeamTrends: jest.fn(),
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

describe('Monitoring service security, auth, CORS, route ordering & error handling', () => {
  const savedEnv = { ...process.env }

  beforeEach(() => {
    jest.clearAllMocks()
    process.env.CLERK_SECRET_KEY = 'sk_test_placeholder'
    process.env.ALLOWED_ORIGINS = ' *, https://monitor.example.com '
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

  async function mockAuth(role: string = 'COMPLIANCE', userId: string = 'compliance-1') {
    const clerk = await import('@clerk/backend')
    ;(clerk.verifyToken as jest.Mock).mockResolvedValue({
      sub: `clerk_${userId}`,
      email: `${userId}@example.com`,
      metadata: { userId, role },
    })
    mockFindUser.mockResolvedValue({ role })
  }

  it('keeps GET /health and GET / public (200) with security headers', async () => {
    const app = await loadApp()

    const health = await app.request('/health')
    expect(health.status).toBe(200)
    assertSecurityHeaders(health, false)

    const root = await app.request('/')
    expect(root.status).toBe(200)
    assertSecurityHeaders(root, false)
  })

  it('rejects unauthenticated requests to /api/monitoring/* with 401 MISSING_TOKEN', async () => {
    const app = await loadApp()

    const res = await app.request('/api/monitoring/alerts/stu-1')
    expect(res.status).toBe(401)
    assertSecurityHeaders(res, true)
    const body = (await res.json()) as { error?: { code?: string } }
    expect(body.error?.code).toBe('MISSING_TOKEN')
  })

  it('trims CORS origins and strips wildcard * when credentials are enabled', async () => {
    const app = await loadApp()

    const bad = await app.request('/health', {
      headers: { Origin: 'https://untrusted.example.com' },
    })
    expect(bad.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const good = await app.request('/health', {
      headers: { Origin: 'https://monitor.example.com' },
    })
    expect(good.headers.get('Access-Control-Allow-Origin')).toBe('https://monitor.example.com')
    expect(good.headers.get('Access-Control-Allow-Credentials')).toBe('true')
  })

  it('returns 400 INVALID_JSON (not 500) on malformed JSON across monitoring POST routes and applies post-auth rate limiting', async () => {
    const app = await loadApp()
    await mockAuth('COMPLIANCE', 'compliance-1')

    const routes = [
      '/api/monitoring/alerts',
      '/api/monitoring/progress-report',
      '/api/monitoring/intervention',
      '/api/monitoring/performance/stu-1',
      '/api/monitoring/risk-assessment',
    ]

    for (const path of routes) {
      const res = await app.request(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-token',
        },
        body: '{malformed json',
      })
      expect(res.status).toBe(400)
      assertSecurityHeaders(res, true)
      expect(res.headers.get('X-RateLimit-Limit')).toBe('200')
      const body = (await res.json()) as { error?: { code?: string } }
      expect(body.error?.code).toBe('INVALID_JSON')
    }
  })

  it('fixes route shadowing: GET /progress-report/unreviewed and GET /intervention/stats hit their dedicated handlers', async () => {
    const app = await loadApp()
    await mockAuth('ADMIN', 'admin-1')

    mockGetUnreviewedReports.mockResolvedValue([{ id: 'rep-1' }])
    mockGetInterventionStats.mockResolvedValue({ total: 3 })

    const unreviewedRes = await app.request('/api/monitoring/progress-report/unreviewed', {
      headers: { Authorization: 'Bearer valid-token' },
    })
    expect(unreviewedRes.status).toBe(200)
    expect(unreviewedRes.headers.get('X-RateLimit-Limit')).toBe('1000')
    expect(mockGetUnreviewedReports).toHaveBeenCalledTimes(1)
    expect(mockGetProgressReport).not.toHaveBeenCalled()

    const statsRes = await app.request('/api/monitoring/intervention/stats', {
      headers: { Authorization: 'Bearer valid-token' },
    })
    expect(statsRes.status).toBe(200)
    expect(mockGetInterventionStats).toHaveBeenCalledTimes(1)
    expect(mockGetInterventionPlan).not.toHaveBeenCalled()
  })
})
