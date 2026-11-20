import { authMiddleware, redirectToSignIn, requireRole } from '@aah/auth/middleware/nextjs';

export const proxy = authMiddleware({
  basePath: '/admin',
  publicRoutes: ['/sign-in(.*)', '/sign-up(.*)', '/api/health'],
  afterAuth(auth, req) {
    if (!auth.userId) {
      return redirectToSignIn({ returnBackUrl: req.url, basePath: '/admin' });
    }

    if (!requireRole(['ADMIN', 'STAFF'])(auth)) {
      return new Response('Forbidden - Admin or staff access only', { status: 403 });
    }
  },
});

export default proxy;

export const config = {
  matcher: [
    '/((?!.+\\.[\\w]+$|_next|api/health(?:/|$)|admin/api/health(?:/|$)).*)',
    '/',
    '/(api(?!/health(?:/|$))|trpc)(.*)',
  ],
};
