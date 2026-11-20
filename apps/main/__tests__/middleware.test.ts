
const mockClerkMiddleware = jest.fn((handler) => handler)
const mockRedirectToSignIn = jest.fn(() => new Response(null, { status: 302 }))
const mockCreateRouteMatcher = jest.fn((routes: string[]) => {
  return (request: { nextUrl?: { pathname?: string } }) => {
    const pathname = request.nextUrl?.pathname ?? '/'
    return routes.some((route) => {
      const pattern = route.replace(/\(\.\*\)/g, '.*').replace(/\//g, '\\/')
      return new RegExp(`^${pattern}$`).test(pathname)
    })
  }
})

jest.mock('@clerk/nextjs/server', () => ({
  clerkMiddleware: (handler: unknown) => mockClerkMiddleware(handler),
  createRouteMatcher: (routes: string[]) => mockCreateRouteMatcher(routes),
  redirectToSignIn: (options: unknown) => mockRedirectToSignIn(options),
}))

import { tryToParsePath } from 'next/dist/lib/try-to-parse-path'
import { getMiddlewareRouteMatcher } from 'next/dist/shared/lib/router/utils/middleware-route-matcher'
import proxyDefault, { proxy, config } from '../proxy'
import { authMiddleware, redirectToSignIn } from '@aah/auth/middleware/nextjs'

const NEXT_DATA_PREFIX = '/:nextData(_next/data/[^/]{1,})?'
const NEXT_SUFFIX = '{(\\.json|\\.rsc|\\.segments/.+\\.segment\\.rsc)}?'

function compileNextMatcher(source: string) {
  const parsed = tryToParsePath(`${NEXT_DATA_PREFIX}${source}${NEXT_SUFFIX}`)
  expect(parsed.error).toBeUndefined()
  expect(parsed.regexStr).toBeDefined()
  return {
    regexp: parsed.regexStr!,
    originalSource: source,
  }
}

function matchesRegexMatcher(source: string, pathname: string): boolean {
  return new RegExp(`^${source}$`).test(pathname)
}

function createAuthMock() {
  const auth = jest.fn() as jest.Mock & { protect: jest.Mock }
  auth.protect = jest.fn()
  return auth
}

describe('Proxy middleware', () => {
  it('should configure clerkMiddleware with public routes and export proxy (named and default)', () => {
    expect(mockClerkMiddleware).toHaveBeenCalled()
    expect(mockCreateRouteMatcher).toHaveBeenCalledWith([
      '/',
      '/sign-in(.*)',
      '/sign-up(.*)',
      '/admin/sign-in(.*)',
      '/admin/sign-up(.*)',
      '/sso-callback',
      '/api/health',
      '/api/webhooks/(.*)',
      '/api/user/sync-clerk',
      '/api/cron/regulation-check',
    ])
    expect(typeof proxy).toBe('function')
    expect(proxyDefault).toBe(proxy)
  })

  it('treats the Clerk webhook relay as public (no auth.protect)', async () => {
    const auth = createAuthMock()
    const request = {
      url: 'http://localhost/api/user/sync-clerk',
      nextUrl: { pathname: '/api/user/sync-clerk' },
    }

    await proxy(auth as never, request as never)

    expect(auth.protect).not.toHaveBeenCalled()
  })

  it('still protects other user-service API routes', async () => {
    const auth = createAuthMock()
    const request = {
      url: 'http://localhost/api/user/profile',
      nextUrl: { pathname: '/api/user/profile' },
    }

    await proxy(auth as never, request as never)

    expect(auth.protect).toHaveBeenCalledTimes(1)
  })

  it.each([
    '/admin/sign-in',
    '/admin/sign-in/factor-one',
    '/admin/sign-up',
    '/sign-in',
    '/sign-up',
    '/sso-callback',
    '/',
    '/api/health',
    '/api/webhooks/clerk',
    '/api/user/sync-clerk',
    '/api/cron/regulation-check',
  ])('treats public route %s as public without calling auth.protect', async (pathname) => {
    const auth = createAuthMock()
    const request = {
      url: `http://localhost${pathname}`,
      nextUrl: { pathname },
    }

    await proxy(auth as never, request as never)

    expect(auth.protect).not.toHaveBeenCalled()
  })

  it.each([
    '/coach/dashboard',
    '/compliance',
    '/admin',
    '/admin/dashboard',
    '/admin/evals',
    '/api/user/profile',
  ])('protects non-public route %s with auth.protect', async (pathname) => {
    const auth = createAuthMock()
    const request = {
      url: `http://localhost${pathname}`,
      nextUrl: { pathname },
    }

    await proxy(auth as never, request as never)

    expect(auth.protect).toHaveBeenCalledTimes(1)
  })

  it('should define matcher config with valid Next.js path-to-regexp patterns', () => {
    expect(config).toBeDefined()
    expect(config.matcher).toBeInstanceOf(Array)
    expect(config.matcher).toHaveLength(2)

    for (const source of config.matcher) {
      expect(() => compileNextMatcher(source)).not.toThrow()
    }
  })

  it('lets API and tRPC routes (excluding /api/health) reach proxy via the API/tRPC matcher', () => {
    const apiMatcher = config.matcher.find((m) => m.includes('trpc'))
    expect(apiMatcher).toBeDefined()

    const nextApiMatcher = getMiddlewareRouteMatcher([compileNextMatcher(apiMatcher!)])

    for (const pathname of [
      '/api/user/sync-clerk',
      '/api/user/profile',
      '/api/webhooks/clerk',
      '/api/cron/regulation-check',
      '/trpc/ping',
      '/api/healthcheck',
      '/api/export.csv',
    ]) {
      expect(matchesRegexMatcher(apiMatcher!, pathname)).toBe(true)
      expect(nextApiMatcher(pathname, {} as never, {})).toBe(true)
    }

    for (const excluded of ['/api/health', '/api/health/']) {
      expect(matchesRegexMatcher(apiMatcher!, excluded)).toBe(false)
      expect(nextApiMatcher(excluded, {} as never, {})).toBe(false)
    }
  })

  it.each([
    '/api/health',
    '/api/health/',
    '/student',
    '/student/',
    '/student/dashboard',
    '/student/api/health',
    '/admin/api/health',
    '/admin/api/health/',
    '/_next/static/chunk.js',
    '/favicon.ico',
  ])('does not match excluded path %s in any config.matcher rule', (pathname) => {
    for (const source of config.matcher) {
      expect(matchesRegexMatcher(source, pathname)).toBe(false)
      const nextMatcher = getMiddlewareRouteMatcher([compileNextMatcher(source)])
      expect(nextMatcher(pathname, {} as never, {})).toBe(false)
    }
  })

  it.each([
    '/',
    '/coach/dashboard',
    '/compliance',
    '/admin',
    '/admin/dashboard',
    '/admin/evals',
    '/admin/sign-in',
    '/api/user/profile',
    '/api/user/sync-clerk',
    '/api/webhooks/clerk',
    '/api/cron/regulation-check',
    '/trpc/ping',
    '/api/healthcheck',
  ])('matches active path %s in config.matcher', (pathname) => {
    expect(config.matcher.some((source) => matchesRegexMatcher(source, pathname))).toBe(true)

    const compiledMatchers = config.matcher.map(compileNextMatcher)
    const nextMatcher = getMiddlewareRouteMatcher(compiledMatchers)
    expect(nextMatcher(pathname, {} as never, {})).toBe(true)
  })

  it('does not run afterAuth redirects on public sign-in routes', async () => {
    mockRedirectToSignIn.mockClear()

    const handler = authMiddleware({
      basePath: '/student',
      publicRoutes: ['/sign-in(.*)'],
      afterAuth(auth, req) {
        if (!auth.userId) {
          return redirectToSignIn({ returnBackUrl: req.url, basePath: '/student' })
        }
      },
    })

    const auth = jest.fn().mockResolvedValue({ userId: null, sessionClaims: null })
    ;(auth as typeof auth & { protect: jest.Mock }).protect = jest.fn()
    const request = {
      url: 'http://localhost/student/sign-in',
      nextUrl: { pathname: '/sign-in' },
    }

    await handler(auth as never, request as never)

    expect((auth as typeof auth & { protect: jest.Mock }).protect).not.toHaveBeenCalled()
    expect(auth).not.toHaveBeenCalled()
    expect(mockRedirectToSignIn).not.toHaveBeenCalled()
  })
})
