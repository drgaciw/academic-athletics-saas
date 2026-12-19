let lastAuthMiddlewareConfig: {
  basePath: string
  publicRoutes: string[]
  afterAuth: (
    auth: { userId: string | null; sessionClaims?: Record<string, unknown> | null },
    req: { url: string; nextUrl?: { pathname: string } }
  ) => Response | void
}

const mockAuthMiddleware = jest.fn((config: typeof lastAuthMiddlewareConfig) => {
  lastAuthMiddlewareConfig = config
  return jest.fn()
})
const mockRedirectToSignIn = jest.fn((opts: unknown) => ({ redirectedToSignIn: true, opts }))
const mockRequireRoleCalls: string[][] = []

jest.mock('@aah/auth/middleware/nextjs', () => ({
  authMiddleware: (config: typeof lastAuthMiddlewareConfig) => mockAuthMiddleware(config),
  redirectToSignIn: (opts: unknown) => mockRedirectToSignIn(opts),
  requireRole: (roles: string[]) => {
    mockRequireRoleCalls.push(roles)
    return (auth: { sessionClaims?: Record<string, unknown> | null }) => {
      const claims = auth.sessionClaims ?? {}
      const role =
        claims.role ??
        (claims.publicMetadata as Record<string, unknown> | undefined)?.role ??
        (claims.metadata as Record<string, unknown> | undefined)?.role
      return typeof role === 'string' && roles.includes(role.toUpperCase())
    }
  },
}))

import middleware, { config } from '../middleware'

describe('Admin middleware', () => {
  beforeEach(() => {
    mockRedirectToSignIn.mockClear()
    mockRequireRoleCalls.length = 0
  })

  it('configures auth with admin base path and public routes', () => {
    expect(mockAuthMiddleware).toHaveBeenCalled()
    expect(lastAuthMiddlewareConfig.basePath).toBe('/admin')
    expect(lastAuthMiddlewareConfig.publicRoutes).toEqual(
      expect.arrayContaining(['/sign-in(.*)', '/sign-up(.*)', '/forbidden', '/api/health'])
    )
    expect(typeof middleware).toBe('function')
    expect(lastAuthMiddlewareConfig.afterAuth).toEqual(expect.any(Function))
  })

  it('defines matcher config', () => {
    expect(config.matcher).toBeInstanceOf(Array)
    expect(config.matcher.length).toBeGreaterThan(0)
  })

  it('redirects unauthenticated requests to sign-in', () => {
    lastAuthMiddlewareConfig.afterAuth(
      { userId: null, sessionClaims: null },
      { url: 'http://localhost:3002/admin/dashboard' }
    )
    expect(mockRedirectToSignIn).toHaveBeenCalledWith({
      returnBackUrl: 'http://localhost:3002/admin/dashboard',
      basePath: '/admin',
    })
  })

  it('allows authenticated sessions without custom JWT role claims to fall through to Prisma guard', () => {
    const res = lastAuthMiddlewareConfig.afterAuth(
      { userId: 'user_1', sessionClaims: {} },
      { url: 'http://localhost:3002/admin/dashboard' }
    )
    expect(res).toBeUndefined()
  })

  it.each(['ADMIN', 'STAFF', 'COMPLIANCE'])('allows %s role claim', (role) => {
    const res = lastAuthMiddlewareConfig.afterAuth(
      { userId: 'user_1', sessionClaims: { metadata: { role } } },
      { url: 'http://localhost:3002/admin/dashboard' }
    )
    expect(res).toBeUndefined()
    expect(mockRequireRoleCalls[0]).toEqual(
      expect.arrayContaining(['ADMIN', 'STAFF', 'COMPLIANCE'])
    )
  })

  it('redirects unauthorized non-API page requests to /admin/forbidden', () => {
    const res = lastAuthMiddlewareConfig.afterAuth(
      { userId: 'user_1', sessionClaims: { metadata: { role: 'STUDENT' } } },
      { url: 'http://localhost:3002/admin/dashboard' }
    ) as Response

    expect(res).toBeDefined()
    expect(res.status).toBeGreaterThanOrEqual(300)
    expect(res.status).toBeLessThan(400)
    expect(res.headers.get('location')).toBe('http://localhost:3002/admin/forbidden')
  })

  it('returns 403 for unauthorized API requests', () => {
    const res = lastAuthMiddlewareConfig.afterAuth(
      { userId: 'user_1', sessionClaims: { metadata: { role: 'STUDENT' } } },
      { url: 'http://localhost:3002/admin/api/students' }
    ) as Response

    expect(res).toBeDefined()
    expect(res.status).toBe(403)
  })
})
