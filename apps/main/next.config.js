/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['@aah/ui', '@aah/database', '@aah/auth', '@aah/ai'],
  serverExternalPackages: ['pg', '@prisma/adapter-pg'],
  async headers() {
    const isProd = process.env.NODE_ENV === 'production'
    const isDev = !isProd
    const csp = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://img.clerk.com https://images.clerk.dev https://www.gravatar.com https://images.unsplash.com",
      "font-src 'self' data:",
      `connect-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://clerk-telemetry.com https://challenges.cloudflare.com${isDev ? ' http://localhost:* ws://localhost:*' : ''}`,
      "frame-src 'self' https://challenges.cloudflare.com https://*.clerk.accounts.dev https://*.clerk.com",
      "worker-src 'self' blob:",
      "form-action 'self' https://*.clerk.accounts.dev https://*.clerk.com",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      ...(isProd ? ['upgrade-insecure-requests'] : []),
    ].join('; ')

    const securityHeaders = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
      },
      { key: 'Content-Security-Policy', value: csp },
      ...(isProd
        ? [
            {
              key: 'Strict-Transport-Security',
              value: 'max-age=63072000; includeSubDomains; preload',
            },
          ]
        : []),
    ]

    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ]
  },
  async rewrites() {
    return [
      // Student Portal zone rewrites
      {
        source: '/student',
        destination: `${process.env.STUDENT_PORTAL_URL || 'http://localhost:3001'}/student`,
      },
      {
        source: '/student/:path*',
        destination: `${process.env.STUDENT_PORTAL_URL || 'http://localhost:3001'}/student/:path*`,
      },
      // Admin Portal zone rewrites
      {
        source: '/admin',
        destination: `${process.env.ADMIN_PORTAL_URL || 'http://localhost:3002'}/admin`,
      },
      {
        source: '/admin/:path*',
        destination: `${process.env.ADMIN_PORTAL_URL || 'http://localhost:3002'}/admin/:path*`,
      },
      // Docs App zone rewrites
      {
        source: '/docs',
        destination: `${process.env.DOCS_APP_URL || 'http://localhost:3003'}/docs`,
      },
      {
        source: '/docs/:path*',
        destination: `${process.env.DOCS_APP_URL || 'http://localhost:3003'}/docs/:path*`,
      },
    ]
  },
}

export default nextConfig
