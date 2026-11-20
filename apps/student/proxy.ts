import { authMiddleware, redirectToSignIn, requireRole } from '@aah/auth/middleware/nextjs';

export const proxy = authMiddleware({
  basePath: '/student',
  publicRoutes: ['/sign-in(.*)', '/sign-up(.*)', '/api/health'],
  afterAuth(auth, req) {
    if (!auth.userId) {
      return redirectToSignIn({ returnBackUrl: req.url, basePath: '/student' });
    }

    if (!requireRole(['STUDENT'])(auth)) {
      return new Response('Unauthorized - Student access only', { status: 403 });
    }
  },
});

export default proxy;

export const config = {
  matcher: [
    '/((?!.+\\.[\\w]+$|_next|api/health(?:/|$)|student/api/health(?:/|$)).*)',
    '/',
    '/(api(?!/health(?:/|$))|trpc)(.*)',
  ],
};
