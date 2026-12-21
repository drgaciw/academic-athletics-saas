/**
 * User Service - Athletic Academics Hub
 * 
 * Microservice responsible for user management, authentication, and authorization.
 * 
 * Features:
 * - User profile management
 * - Role-based access control (RBAC)
 * - Clerk webhook integration for user synchronization
 * - Health check endpoint
 * 
 * @packageDocumentation
 */

import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  correlationMiddleware,
  rateLimitMiddleware,
  requireAuth,
} from '@aah/auth'
import {
  createLogger,
  createErrorHandler,
  requestLogger,
  errorLogger,
  successResponse,
  securityHeadersMiddleware,
  parseAllowedOrigins,
  startNodeServer,
  shouldStartNodeServer,
} from '@aah/api-utils'
import { validateEnv, userServiceEnvSchema } from '@aah/config/env'

// Import routes
import profileRoutes from './routes/profile'
import rolesRoutes from './routes/roles'
import syncRoutes from './routes/sync'

// Load .env files when present; deployments and CI set real environment variables
for (const file of ['.env', '../../.env']) {
  const path = resolve(process.cwd(), file)
  if (existsSync(path)) {
    process.loadEnvFile(path)
  }
}

// Validate environment variables
const env = validateEnv(userServiceEnvSchema)

// Create logger instance
const logger = createLogger('user-service', {
  minLevel: env.LOG_LEVEL,
  prettyPrint: env.NODE_ENV === 'development',
})

// Create Hono app
const app = new Hono()

// =============================================================================
// GLOBAL MIDDLEWARE
// =============================================================================

// Global security headers before CORS, auth, and routes
app.use('*', securityHeadersMiddleware())

// Correlation ID for distributed tracing
app.use('*', correlationMiddleware({
  headerName: 'X-Correlation-ID',
  includeInResponse: true,
}))

// Request/response logging
app.use('*', requestLogger(logger))
app.use('*', errorLogger(logger))

// CORS configuration
app.use('*', cors({
  origin: parseAllowedOrigins(env.ALLOWED_ORIGINS, { credentials: env.CORS_CREDENTIALS }),
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowHeaders: [
    'Content-Type',
    'Authorization',
    'X-Correlation-ID',
    'X-Request-ID',
  ],
  credentials: env.CORS_CREDENTIALS,
  maxAge: 86400, // 24 hours
}))

// Public rate limiting (skips /health and /api/*; /api/* is rate-limited per route/post-auth)
app.use('*', rateLimitMiddleware({
  windowMs: env.RATE_LIMIT_WINDOW,
  max: env.RATE_LIMIT_MAX_REQUESTS,
  skip: (c) => c.req.path === '/health' || c.req.path.startsWith('/api/'),
}))

// =============================================================================
// PUBLIC ROUTES
// =============================================================================

/**
 * Health check endpoint
 * Returns service health status
 */
app.get('/health', (c) => {
  const correlationId = c.get('correlationId') as string | undefined
  
  return c.json(successResponse({
    status: 'healthy',
    service: 'user-service',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    environment: env.NODE_ENV,
  }, correlationId))
})

/**
 * Service info endpoint
 * Returns service metadata
 */
app.get('/info', (c) => {
  const correlationId = c.get('correlationId') as string | undefined
  
  return c.json(successResponse({
    name: 'User Service',
    description: 'User management and authentication microservice',
    version: '2.0.0',
    endpoints: {
      health: '/health',
      profile: '/api/user/profile',
      roles: '/api/user/roles',
      sync: '/api/user/sync-clerk',
    },
  }, correlationId))
})

// =============================================================================
// PROTECTED ROUTES (require authentication)
// =============================================================================

// Clerk webhook ingress (POST /api/user/sync-clerk). Clerk calls this with
// Svix signature headers, never a session JWT, so it must be mounted BEFORE
// the requireAuth() gate below -- the route verifies the Svix signature itself.
app.use('/api/user/sync-clerk', rateLimitMiddleware({
  windowMs: env.RATE_LIMIT_WINDOW,
  max: env.RATE_LIMIT_MAX_REQUESTS,
}))
app.route('/api/user', syncRoutes)

// Apply authentication and post-auth tiered rate limiting to all remaining /api routes
app.use('/api/*', requireAuth())
app.use('/api/*', rateLimitMiddleware({
  windowMs: env.RATE_LIMIT_WINDOW,
  max: env.RATE_LIMIT_MAX_REQUESTS,
  maxAuthenticated: 200,
  maxAdmin: 1000,
}))

// Mount route handlers
app.route('/api/user/profile', profileRoutes)
app.route('/api/user/roles', rolesRoutes)

// =============================================================================
// ERROR HANDLING
// =============================================================================

/**
 * 404 Not Found handler
 */
app.notFound((c) => {
  const correlationId = c.get('correlationId') as string | undefined
  
  return c.json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'The requested resource was not found',
      path: c.req.path,
      method: c.req.method,
      timestamp: new Date().toISOString(),
      requestId: correlationId,
    },
  }, 404)
})

/**
 * Global error handler
 */
app.onError(createErrorHandler(logger))

// =============================================================================
// SERVER STARTUP
// =============================================================================

const port = env.PORT

logger.info('User Service starting', {
  port,
  environment: env.NODE_ENV,
  version: '2.0.0',
})

// Export for Vercel serverless or local development
export default {
  port,
  fetch: app.fetch,
}

// For local development with tsx
if (env.NODE_ENV === 'development' && shouldStartNodeServer()) {
  startNodeServer(app.fetch, port)
  console.log(`🚀 User Service running on http://localhost:${port}`)
  console.log(`📊 Health check: http://localhost:${port}/health`)
  console.log(`📖 Service info: http://localhost:${port}/info`)
}
