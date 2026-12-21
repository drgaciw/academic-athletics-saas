jest.mock('@clerk/backend', () => ({
  verifyToken: jest.fn(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    studentProfile: {
      findUnique: jest.fn(),
    },
    tutoringSession: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  },
}))

import { Hono } from 'hono'
import { createErrorHandler } from '@aah/api-utils'
import { AppError } from '../middleware/errorHandler'

const baseEnv = {
  DATABASE_URL: 'postgresql://localhost:5432/aah',
  CLERK_SECRET_KEY: 'sk_test_placeholder',
  JWT_SECRET: 'a'.repeat(32),
  ENCRYPTION_KEY: 'b'.repeat(32),
  ALLOWED_ORIGINS: ' *, https://support.example.com ',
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

describe('Support service security, AppError status mapping & rate-limit ordering', () => {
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

  it('preserves 400, 403, and 404 status codes when support AppError is handled by createErrorHandler', async () => {
    const app = new Hono()
    app.onError(createErrorHandler())
    app.get('/bad', () => {
      throw new AppError(400, 'MISSING_STUDENT_ID', 'studentId is required')
    })
    app.get('/forbidden', () => {
      throw new AppError(403, 'FORBIDDEN', 'Forbidden')
    })
    app.get('/not-found', () => {
      throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student not found')
    })

    expect((await app.request('/bad')).status).toBe(400)
    expect((await app.request('/forbidden')).status).toBe(403)
    expect((await app.request('/not-found')).status).toBe(404)
  })

  it('applies security headers and hardened CORS on /health, and post-auth rate limiting + 403 error mapping on /api/support/*', async () => {
    const server = await loadApp()

    const health = await server.fetch(
      new Request('http://localhost/health', {
        headers: { Origin: 'https://support.example.com' },
      })
    )
    expect(health.status).toBe(200)
    assertSecurityHeaders(health, false)
    expect(health.headers.get('Access-Control-Allow-Origin')).toBe('https://support.example.com')

    const evilCors = await server.fetch(
      new Request('http://localhost/health', {
        headers: { Origin: 'https://evil.example.com' },
      })
    )
    expect(evilCors.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const unauth = await server.fetch(new Request('http://localhost/api/support/tutoring/sessions/other-profile'))
    expect(unauth.status).toBe(401)
    assertSecurityHeaders(unauth, true)

    const clerk = await import('@clerk/backend')
    ;(clerk.verifyToken as jest.Mock).mockResolvedValue({
      sub: 'clerk_stu_1',
      email: 'stu@example.com',
      metadata: { userId: 'stu-1', role: 'STUDENT_ATHLETE' },
    })
    const db = await import('@aah/database')
    ;(db.prisma.user.findUnique as jest.Mock).mockResolvedValue({
      studentProfile: { id: 'own-profile' },
    })

    const badRequest = await server.fetch(
      new Request('http://localhost/api/support/tutoring/availability', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )
    expect(badRequest.status).toBe(400)
    assertSecurityHeaders(badRequest, true)
    expect(badRequest.headers.get('X-RateLimit-Limit')).toBe('200')

    const forbidden = await server.fetch(
      new Request('http://localhost/api/support/tutoring/sessions/other-profile', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )
    expect(forbidden.status).toBe(403)
    assertSecurityHeaders(forbidden, true)
    expect(forbidden.headers.get('X-RateLimit-Limit')).toBe('200')
  })
})
