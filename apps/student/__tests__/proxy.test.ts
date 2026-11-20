import { tryToParsePath } from 'next/dist/lib/try-to-parse-path'
import { getMiddlewareRouteMatcher } from 'next/dist/shared/lib/router/utils/middleware-route-matcher'

let lastAuthMiddlewareConfig: unknown

const mockAuthMiddleware = jest.fn((middlewareConfig: unknown) => {
  lastAuthMiddlewareConfig = middlewareConfig
  return jest.fn()
})
const mockRedirectToSignIn = jest.fn((options?: unknown) => ({
  status: 307,
  redirectOptions: options,
}))
const mockRequireRole = jest.fn(
  (roles: string[]) =>
    (auth: { sessionClaims?: { metadata?: { role?: string }; role?: string } | null }) => {
      const role = auth.sessionClaims?.metadata?.role ?? auth.sessionClaims?.role
      return typeof role === 'string' && roles.includes(role)
    }
)

jest.mock('@aah/auth/middleware/nextjs', () => ({
  authMiddleware: (middlewareConfig: unknown) => mockAuthMiddleware(middlewareConfig),
  redirectToSignIn: (options: unknown) => mockRedirectToSignIn(options),
  requireRole: (roles: string[]) => mockRequireRole(roles),
}))

import defaultProxy, { proxy, config } from '../proxy'

type RouteMatchRequest = Parameters<ReturnType<typeof getMiddlewareRouteMatcher>>[1]
const fakeRequest = { headers: {} } as unknown as RouteMatchRequest

describe('Student proxy', () => {
  beforeEach(() => {
    mockRedirectToSignIn.mockClear()
    mockRequireRole.mockClear()
  })

  it('configures auth with student basePath, publicRoutes, and proxy exports', () => {
    expect(mockAuthMiddleware).toHaveBeenCalledTimes(1)
    const passed = lastAuthMiddlewareConfig as {
      basePath: string
      publicRoutes: string[]
      afterAuth: (auth: unknown, req: unknown) => unknown
    }
    expect(passed.basePath).toBe('/student')
    expect(passed.publicRoutes).toEqual(
      expect.arrayContaining(['/sign-in(.*)', '/sign-up(.*)', '/api/health'])
    )
    expect(typeof proxy).toBe('function')
    expect(defaultProxy).toBe(proxy)
    expect(passed.afterAuth).toEqual(expect.any(Function))
  })

  it('redirects unauthenticated requests to sign-in with student basePath', () => {
    const passed = lastAuthMiddlewareConfig as {
      afterAuth: (auth: unknown, req: unknown) => unknown
    }
    const result = passed.afterAuth(
      { userId: null, sessionClaims: null },
      { url: 'http://localhost:3001/student/dashboard' }
    )

    expect(mockRedirectToSignIn).toHaveBeenCalledWith({
      returnBackUrl: 'http://localhost:3001/student/dashboard',
      basePath: '/student',
    })
    expect(result).toEqual({
      status: 307,
      redirectOptions: {
        returnBackUrl: 'http://localhost:3001/student/dashboard',
        basePath: '/student',
      },
    })
  })

  it.each(['ADMIN', 'STAFF', 'COACH', undefined])(
    'returns 403 for authenticated user with non-STUDENT role (%s)',
    (role) => {
      const passed = lastAuthMiddlewareConfig as {
        afterAuth: (auth: unknown, req: unknown) => unknown
      }
      const sessionClaims = role ? { metadata: { role } } : null
      const result = passed.afterAuth(
        { userId: 'user_123', sessionClaims },
        { url: 'http://localhost:3001/student/dashboard' }
      )

      expect(mockRequireRole).toHaveBeenCalledWith(['STUDENT'])
      expect(result).toBeInstanceOf(Response)
      expect((result as Response).status).toBe(403)
    }
  )

  it('allows authenticated users with STUDENT role', () => {
    const passed = lastAuthMiddlewareConfig as {
      afterAuth: (auth: unknown, req: unknown) => unknown
    }
    const result = passed.afterAuth(
      { userId: 'user_123', sessionClaims: { metadata: { role: 'STUDENT' } } },
      { url: 'http://localhost:3001/student/dashboard' }
    )

    expect(mockRequireRole).toHaveBeenCalledWith(['STUDENT'])
    expect(mockRedirectToSignIn).not.toHaveBeenCalled()
    expect(result).toBeUndefined()
  })

  it('defines valid Next.js matcher entries', () => {
    expect(config.matcher).toBeInstanceOf(Array)
    expect(config.matcher.length).toBeGreaterThan(0)

    for (const pattern of config.matcher) {
      const parsed = tryToParsePath(pattern)
      expect(parsed.error).toBeUndefined()
      expect(parsed.regexStr).toEqual(expect.any(String))
    }
  })

  it('excludes /api/health variants across ALL matcher entries', () => {
    const excludedPaths = [
      '/api/health',
      '/api/health/',
      '/student/api/health',
      '/student/api/health/',
    ]

    for (const pattern of config.matcher) {
      const parsed = tryToParsePath(pattern)
      expect(parsed.error).toBeUndefined()
      const entryRegex = new RegExp(parsed.regexStr!)

      for (const path of excludedPaths) {
        expect({ pattern, path, matched: entryRegex.test(path) }).toEqual({
          pattern,
          path,
          matched: false,
        })
      }

      const basePathSource = pattern === '/' ? '/student' : `/student${pattern}`
      const basePathParsed = tryToParsePath(basePathSource)
      expect(basePathParsed.error).toBeUndefined()
      const basePathMatcher = getMiddlewareRouteMatcher([
        { regexp: basePathParsed.regexStr!, originalSource: pattern },
      ])

      for (const path of ['/student/api/health', '/student/api/health/']) {
        expect({ basePathSource, path, matched: basePathMatcher(path, fakeRequest, {}) }).toEqual({
          basePathSource,
          path,
          matched: false,
        })
      }
    }
  })

  it('still matches student pages, APIs, and tRPC routes', () => {
    const includedPaths = [
      '/',
      '/dashboard',
      '/chat',
      '/sign-in',
      '/api/chat',
      '/api/students',
      '/trpc/ping',
    ]

    const routeMatcher = getMiddlewareRouteMatcher(
      config.matcher.map((pattern) => ({
        regexp: tryToParsePath(pattern).regexStr!,
        originalSource: pattern,
      }))
    )

    for (const path of includedPaths) {
      expect({ path, matched: routeMatcher(path, fakeRequest, {}) }).toEqual({
        path,
        matched: true,
      })
    }

    const basePathMatcher = getMiddlewareRouteMatcher(
      config.matcher.map((pattern) => {
        const basePathSource = pattern === '/' ? '/student' : `/student${pattern}`
        return {
          regexp: tryToParsePath(basePathSource).regexStr!,
          originalSource: pattern,
        }
      })
    )

    for (const path of [
      '/student',
      '/student/',
      '/student/dashboard',
      '/student/chat',
      '/student/sign-in',
      '/student/api/chat',
      '/student/api/students',
      '/student/trpc/ping',
    ]) {
      expect({ path, matched: basePathMatcher(path, fakeRequest, {}) }).toEqual({
        path,
        matched: true,
      })
    }
  })
})
