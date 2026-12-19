import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger as honoLogger } from 'hono/logger'
import { requireAuth, aiRateLimiter } from '@aah/auth'
import {
  createLogger,
  createErrorHandler,
  securityHeadersMiddleware,
  parseAllowedOrigins,
  startNodeServer,
  shouldStartNodeServer,
} from '@aah/api-utils'
import { env } from './config'
import { chatRouter } from './routes/chat'
import { advisingRouter } from './routes/advising'
import { complianceRouter } from './routes/compliance'
import { predictRouter } from './routes/predict'
import { agentRouter } from './routes/agent'
import { knowledgeRouter } from './routes/knowledge'
import { feedbackRouter } from './routes/feedback'
import { embeddingsRouter } from './routes/embeddings'
import { errorDiagnosticsRouter } from './routes/error-diagnostics'
import auditRouter from './routes/audit'

// Configuration is validated when importing env.
// The service will fail fast on startup if env is invalid.
void env;

const serviceLogger = createLogger('ai-service', {
  minLevel: (process.env.LOG_LEVEL as 'debug' | 'info' | 'warn' | 'error') || 'info',
  prettyPrint: process.env.NODE_ENV === 'development',
})

// Initialize Hono app
const app = new Hono()

// Global security headers before CORS, auth, and routes
app.use('*', securityHeadersMiddleware())

// Global middleware
app.use('*', honoLogger())
app.use(
  '*',
  cors({
    origin: parseAllowedOrigins(process.env.ALLOWED_ORIGINS, { credentials: true }),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Correlation-ID', 'X-Request-ID', 'X-User-Id', 'X-User-Role'],
    maxAge: 86400,
  })
)

// Public health check
app.get('/health', (c) => {
  const aiConfigured = Boolean(process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY)
  return c.json({
    status: 'healthy',
    service: 'ai-service',
    timestamp: new Date().toISOString(),
    version: '2.0.0',
    aiConfigured,
  })
})

// Zero-Trust authentication and post-auth AI rate limiting on all /api/* routes
app.use('/api/*', requireAuth())
app.use('/api/*', aiRateLimiter())

// Fail closed on AI endpoints when no provider API key is configured
app.use('/api/ai/*', async (c, next) => {
  if (!process.env.OPENAI_API_KEY && !process.env.ANTHROPIC_API_KEY) {
    return c.json(
      {
        error: {
          code: 'AI_PROVIDER_NOT_CONFIGURED',
          message: 'No AI provider API key is configured (set OPENAI_API_KEY or ANTHROPIC_API_KEY).',
          timestamp: new Date().toISOString(),
        },
      },
      503
    )
  }
  await next()
})

// API routes
app.route('/api/ai/chat', chatRouter)
app.route('/api/ai/advising', advisingRouter)
app.route('/api/ai/compliance', complianceRouter)
app.route('/api/ai/predict', predictRouter)
app.route('/api/ai/agent', agentRouter)
app.route('/api/ai/knowledge', knowledgeRouter)
app.route('/api/ai/feedback', feedbackRouter)
app.route('/api/ai/embeddings', embeddingsRouter)
app.route('/api/ai/error-diagnostics', errorDiagnosticsRouter)
app.route('/api/ai/audit', auditRouter)

// 404 handler
app.notFound((c) => {
  return c.json(
    {
      error: {
        code: 'NOT_FOUND',
        message: 'The requested endpoint does not exist',
        timestamp: new Date().toISOString(),
      },
    },
    404
  )
})

// Unified error handler (handles HTTPException, SyntaxError, ZodError, never leaks stack traces)
app.onError(createErrorHandler(serviceLogger))

// Start server (for local development)
if (process.env.NODE_ENV !== 'production' && shouldStartNodeServer()) {
  const port = Number(process.env.PORT || 3007)
  startNodeServer(app.fetch, port)
  console.log(`🚀 AI Service starting on port ${port}`)
  console.log(`📍 Health check: http://localhost:${port}/health`)
  console.log(`🤖 Chat API: http://localhost:${port}/api/ai/chat`)
}

export default app
