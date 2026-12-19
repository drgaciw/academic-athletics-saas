jest.mock('@clerk/backend', () => ({
  verifyToken: jest.fn(),
}))

jest.mock('ai', () => ({
  streamText: jest.fn(),
  generateText: jest.fn(),
  embed: jest.fn(),
  embedMany: jest.fn(),
  tool: jest.fn((def: unknown) => def),
}))

jest.mock('@aah/database', () => ({
  prisma: {},
}))

jest.mock('@aah/ai', () => ({}))

const mockChatSync = jest.fn()

jest.mock('../services/chatService', () => ({
  UserNotFoundError: class UserNotFoundError extends Error {
    code = 'USER_NOT_FOUND'
    statusCode = 404
  },
  chatService: {
    chat: jest.fn(),
    chatSync: (...args: unknown[]) => mockChatSync(...args),
    getConversationHistoryForUser: jest.fn(),
    getUserConversations: jest.fn(),
    deleteConversation: jest.fn(),
  },
}))

const baseEnv = {
  DATABASE_URL: 'postgresql://localhost:5432/aah',
  CLERK_SECRET_KEY: 'sk_test_placeholder',
  JWT_SECRET: 'a'.repeat(32),
  ENCRYPTION_KEY: 'b'.repeat(32),
  AI_SERVICE_URL: 'http://localhost:3007',
  OPENAI_API_KEY: 'sk-test-openai-key',
  ALLOWED_ORIGINS: ' *, https://ai.example.com ',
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

describe('AI service security, auth, CORS, rate-limiting & error handling', () => {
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

  it('keeps GET /health public (200) with security headers and enforces CORS allowlist', async () => {
    const app = await loadApp()

    const health = await app.request('/health', {
      headers: { Origin: 'https://ai.example.com' },
    })
    expect(health.status).toBe(200)
    assertSecurityHeaders(health, false)
    expect(health.headers.get('Access-Control-Allow-Origin')).toBe('https://ai.example.com')

    const badOrigin = await app.request('/health', {
      headers: { Origin: 'https://evil.example.com' },
    })
    expect(badOrigin.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('fails closed with 401 MISSING_TOKEN on unauthenticated /api/ai/chat with security headers', async () => {
    const app = await loadApp()

    const res = await app.request('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hello', stream: false }),
    })

    expect(res.status).toBe(401)
    assertSecurityHeaders(res, true)
    const body = (await res.json()) as { error?: { code?: string } }
    expect(body.error?.code).toBe('MISSING_TOKEN')
  })

  it('returns 400 with ZERO stack trace on malformed JSON when authenticated, and applies aiRateLimiter after requireAuth', async () => {
    process.env.NODE_ENV = 'development'
    const app = await loadApp()
    const clerk = await import('@clerk/backend')
    ;(clerk.verifyToken as jest.Mock).mockResolvedValue({
      sub: 'clerk_stu_1',
      email: 'stu@example.com',
      metadata: { userId: 'stu-1', role: 'STUDENT_ATHLETE' },
    })

    const res = await app.request('/api/ai/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token',
      },
      body: '{not-valid-json',
    })

    expect(res.status).toBe(400)
    assertSecurityHeaders(res, true)
    expect(res.headers.get('X-RateLimit-Limit')).toBe('50')

    const raw = await res.text()
    expect(raw).not.toContain('stack')
    expect(raw).not.toContain('at ')
    const body = JSON.parse(raw) as { error?: { code?: string; details?: unknown } }
    expect(body.error?.code).toBe('INVALID_JSON')
    expect(body.error?.details).toBeUndefined()
  })

  it('prefers authenticated user context over spoofed X-User-Id, X-User-Role headers and body.userId', async () => {
    const app = await loadApp()
    const clerk = await import('@clerk/backend')
    ;(clerk.verifyToken as jest.Mock).mockResolvedValue({
      sub: 'clerk_real_student',
      email: 'real@example.com',
      metadata: { userId: 'real-student-id', role: 'STUDENT_ATHLETE' },
    })

    mockChatSync.mockResolvedValue({
      conversationId: 'conv-1',
      response: 'Preliminary support.',
      model: 'gpt-4o-mini',
      tokenUsage: { prompt: 1, completion: 1, total: 2 },
      cost: 0,
    })

    const res = await app.request('/api/ai/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token',
        'X-User-Id': 'spoofed-header-id',
        'X-User-Role': 'ADMIN',
      },
      body: JSON.stringify({
        message: 'Am I eligible?',
        userId: 'spoofed-body-id',
        stream: false,
      }),
    })

    expect(res.status).toBe(200)
    assertSecurityHeaders(res, true)
    expect(mockChatSync).toHaveBeenCalledWith(
      'real-student-id',
      'Am I eligible?',
      expect.objectContaining({
        userRole: 'STUDENT',
      })
    )
  })
})
