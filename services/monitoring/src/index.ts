// Monitoring Service - Main Application
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger as honoLogger } from 'hono/logger'
import { requireAuth, rateLimitMiddleware } from '@aah/auth'
import {
  createLogger,
  createErrorHandler,
  securityHeadersMiddleware,
  parseAllowedOrigins,
  startNodeServer,
  shouldStartNodeServer,
} from '@aah/api-utils'
import { requireStaffRole } from './middleware/staffRole'

// Import routes
import performanceRoutes from './routes/performance'
import reportsRoutes from './routes/reports'
import alertsRoutes from './routes/alerts'
import interventionRoutes from './routes/intervention'
import analyticsRoutes from './routes/analytics'
import riskRoutes from './routes/risk'
import pusherRoutes from './routes/pusher'

const serviceLogger = createLogger('monitoring-service', {
  minLevel: (process.env.LOG_LEVEL as 'debug' | 'info' | 'warn' | 'error') || 'info',
  prettyPrint: process.env.NODE_ENV === 'development',
})

const app = new Hono()

// Global security headers before CORS, auth, and routes
app.use('*', securityHeadersMiddleware())

// Middleware
app.use('*', honoLogger())
app.use(
  '*',
  cors({
    origin: parseAllowedOrigins(process.env.ALLOWED_ORIGINS, { credentials: true }),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Correlation-ID', 'X-Request-ID'],
    maxAge: 86400,
  })
)

// Public health check endpoint
app.get('/health', (c) => {
  return c.json({
    status: 'healthy',
    service: 'monitoring',
    timestamp: new Date().toISOString(),
    version: '2.0.0',
  })
})

// Public root endpoint
app.get('/', (c) => {
  return c.json({
    service: 'Monitoring Service',
    version: '2.0.0',
    description:
      'Academic performance tracking, progress reports, and early intervention alerts',
    endpoints: {
      performance: '/api/monitoring/performance/:studentId',
      progressReports: '/api/monitoring/progress-report',
      alerts: '/api/monitoring/alerts/:studentId',
      intervention: '/api/monitoring/intervention',
      analytics: '/api/monitoring/analytics/team/:teamId',
      riskAssessment: '/api/monitoring/risk-assessment',
    },
    features: [
      'Performance metrics tracking (GPA, attendance, credit hours)',
      'Faculty progress report submission and management',
      'Threshold-based alert generation',
      'Intervention plan creation and tracking',
      'Team-wide analytics and trends',
      'AI-powered risk assessment',
      'Real-time WebSocket notifications via Pusher',
    ],
  })
})

// Zero-Trust authentication and post-auth rate limiting on all /api/* routes
app.use('/api/*', requireAuth())
app.use('/api/*', rateLimitMiddleware())

// Open to any signed-in user, because it checks each channel itself: students may
// subscribe to their own. It must stay above the role limit.
app.route('/api/monitoring/pusher', pusherRoutes)

// Everything below is for admin and compliance staff only
app.use('/api/*', requireStaffRole())

// Mount protected routes
app.route('/api/monitoring/performance', performanceRoutes)
app.route('/api/monitoring/progress-report', reportsRoutes)
app.route('/api/monitoring/alerts', alertsRoutes)
app.route('/api/monitoring/intervention', interventionRoutes)
app.route('/api/monitoring/analytics', analyticsRoutes)
app.route('/api/monitoring/risk-assessment', riskRoutes)

// 404 handler
app.notFound((c) => {
  return c.json(
    {
      error: {
        code: 'NOT_FOUND',
        message: 'Endpoint not found',
        timestamp: new Date().toISOString(),
      },
    },
    404
  )
})

// Unified error handler
app.onError(createErrorHandler(serviceLogger))

// Export for Vercel serverless
export default app

// For local development
if (process.env.NODE_ENV !== 'production' && shouldStartNodeServer()) {
  const port = Number(process.env.PORT || 3004)
  startNodeServer(app.fetch, port)
  console.log(`🚀 Monitoring Service running on http://localhost:${port}`)
  console.log(`📊 Health check: http://localhost:${port}/health`)
  console.log(`📈 Performance API: http://localhost:${port}/api/monitoring/performance`)
  console.log(`📝 Progress Reports API: http://localhost:${port}/api/monitoring/progress-report`)
  console.log(`🚨 Alerts API: http://localhost:${port}/api/monitoring/alerts`)
  console.log(`🎯 Intervention API: http://localhost:${port}/api/monitoring/intervention`)
  console.log(`📊 Analytics API: http://localhost:${port}/api/monitoring/analytics`)
  console.log(`⚠️ Risk Assessment API: http://localhost:${port}/api/monitoring/risk-assessment`)
}
