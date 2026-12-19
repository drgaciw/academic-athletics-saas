import { NextResponse } from 'next/server';
import { authMiddleware, redirectToSignIn, requireRole } from '@aah/auth/middleware/nextjs';

const ALLOWED_ADMIN_ROLES = ['ADMIN', 'STAFF', 'COMPLIANCE'];

function hasCustomRoleClaim(sessionClaims: Record<string, unknown> | null | undefined): boolean {
  if (!sessionClaims) {
    return false;
  }

  const raw =
    sessionClaims.role ??
    (sessionClaims.publicMetadata as Record<string, unknown> | undefined)?.role ??
    (sessionClaims.metadata as Record<string, unknown> | undefined)?.role;

  if (Array.isArray(raw)) {
    return raw.length > 0;
  }

  return Boolean(raw);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const middleware = authMiddleware({
  basePath: '/admin',
  publicRoutes: ['/sign-in(.*)', '/sign-up(.*)', '/forbidden', '/api/health'],
  afterAuth(auth, req) {
    if (!auth.userId) {
      return redirectToSignIn({ returnBackUrl: req.url, basePath: '/admin' });
    }

    // Allow authenticated sessions without custom JWT role claims to fall through
    // to Prisma-backed requireAdminPageAccess() / requireAdminActionAccess().
    if (!hasCustomRoleClaim(auth.sessionClaims)) {
      return;
    }

    if (!requireRole(ALLOWED_ADMIN_ROLES)(auth)) {
      const requestUrl = new URL(req.url);
      const pathname = requestUrl.pathname;
      const isApiRequest =
        pathname.startsWith('/admin/api/') ||
        pathname === '/admin/api' ||
        pathname.startsWith('/api/') ||
        pathname === '/api';

      if (isApiRequest) {
        return new Response('Forbidden - Admin, staff, or compliance access only', {
          status: 403,
        });
      }

      return NextResponse.redirect(new URL('/admin/forbidden', requestUrl.origin));
    }
  },
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default middleware as any;

export const config = {
  matcher: ['/((?!.+\\.[\\w]+$|_next).*)', '/', '/(api|trpc)(.*)'],
};
