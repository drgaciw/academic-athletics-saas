import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger as honoLogger } from 'hono/logger';
import { prettyJSON } from 'hono/pretty-json';
import { requireAuth, rateLimitMiddleware } from '@aah/auth';
import {
  createLogger,
  createErrorHandler,
  securityHeadersMiddleware,
  parseAllowedOrigins,
  startNodeServer,
  shouldStartNodeServer,
} from '@aah/api-utils';
import { requireStaffRole } from './middleware/staffRole';

// Import routes
import travelLetterRoutes from './routes/travelLetter';
import absenceRoutes from './routes/absence';
import emailRoutes from './routes/email';
import calendarRoutes from './routes/calendar';
import lmsRoutes from './routes/lms';
import sisRoutes from './routes/sis';
import transcriptRoutes from './routes/transcript';
import reminderRoutes from './routes/reminders';

const serviceLogger = createLogger('integration-service', {
  minLevel: (process.env.LOG_LEVEL as 'debug' | 'info' | 'warn' | 'error') || 'info',
  prettyPrint: process.env.NODE_ENV === 'development',
});

const app = new Hono();

// Global security headers before CORS, auth, and routes
app.use('*', securityHeadersMiddleware());

// Middleware
app.use(
  '*',
  cors({
    origin: parseAllowedOrigins(process.env.ALLOWED_ORIGINS, { credentials: true }),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Correlation-ID', 'X-Request-ID'],
    maxAge: 86400,
  })
);
app.use('*', honoLogger());
if (process.env.NODE_ENV === 'development') {
  app.use('*', prettyJSON());
}

// Unified error handling middleware
app.onError(createErrorHandler(serviceLogger));

// Public health check
app.get('/health', (c) => {
  return c.json({
    status: 'healthy',
    service: 'integration',
    timestamp: new Date().toISOString(),
  });
});

// Zero-Trust authentication and post-auth rate limiting on all /api/* routes
app.use('/api/*', requireAuth());
app.use('/api/*', rateLimitMiddleware());

// Every route below is for admin and compliance staff only
app.use('/api/*', requireStaffRole());

// Routes
app.route('/api/integration/travel-letter', travelLetterRoutes);
app.route('/api/integration/absence-notification', absenceRoutes);
app.route('/api/integration/email', emailRoutes);
app.route('/api/integration/calendar', calendarRoutes);
app.route('/api/integration/lms', lmsRoutes);
app.route('/api/integration/sis', sisRoutes);
app.route('/api/integration/transcript', transcriptRoutes);
app.route('/api/integration/reminders', reminderRoutes);

// 404 handler
app.notFound((c) => {
  return c.json({
    error: {
      code: 'NOT_FOUND',
      message: 'Endpoint not found',
      timestamp: new Date().toISOString(),
      requestId: c.req.header('x-request-id') || crypto.randomUUID(),
    },
  }, 404);
});

const port = Number(process.env.PORT || 3006);

if (process.env.NODE_ENV !== 'production' && shouldStartNodeServer()) {
  startNodeServer(app.fetch, port);
  console.log(`Integration Service running on port ${port}`);
}

export default app;
