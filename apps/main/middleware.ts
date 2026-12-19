import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';

const isPublicRoute = createRouteMatcher([
  '/',
  '/sign-in(.*)',
  '/sign-up(.*)',
  '/sso-callback',
  '/api/health',
  // Clerk -> user-service webhook relay. Clerk authenticates with Svix
  // signature headers (verified in the user service), not a Clerk session, so
  // auth.protect() would 401 every webhook delivery.
  '/api/user/sync-clerk',
  '/api/cron/regulation-check',
  // Multi-zone public routes forwarded to apps/student and apps/admin
  '/docs',
  '/docs/api/health',
  '/student/sign-in(.*)',
  '/student/sign-up(.*)',
  '/student/forbidden',
  '/student/api/health',
  '/admin/sign-in(.*)',
  '/admin/sign-up(.*)',
  '/admin/forbidden',
  '/admin/api/health',
]);

export default clerkMiddleware(
  async (auth, request) => {
    if (!isPublicRoute(request)) {
      await auth.protect();
    }
  },
  {
    signInUrl: '/sign-in',
    signUpUrl: '/sign-up',
  }
);

export const config = {
  matcher: [
    '/((?!_next|[^?]*\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
};
