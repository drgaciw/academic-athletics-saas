/**
 * Error Handler Middleware
 * Global error handling for Hono applications
 */

import type { Context, ErrorHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  AppError,
  NotFoundError,
  formatErrorResponse,
  getStatusCode,
  isOperationalError,
} from '../utils/errors';
import { Logger } from '../utils/logging';

/**
 * Create error handler middleware for Hono
 */
export function createErrorHandler(logger?: Logger): ErrorHandler {
  return (error: Error, c: Context) => {
    const requestId = c.get('requestId');
    const path = c.req.path;

    // Log the error server-side (including stack traces for unexpected errors)
    if (logger) {
      if (isOperationalError(error)) {
        logger.warn('Operational error occurred', {
          error: error.message,
          code: error instanceof AppError ? error.code : error.name,
          category: error instanceof AppError ? error.category : undefined,
          requestId,
          path,
        });
      } else {
        logger.error('Unexpected error occurred', error, {
          requestId,
          path,
        });
      }
    }

    // Get status code
    const statusCode = getStatusCode(error);

    // Format error response (never includes stack trace)
    const response = formatErrorResponse(error, requestId, path);

    // Return error response
    return c.json(response, statusCode as ContentfulStatusCode);
  };
}

/**
 * Not found handler
 */
export function notFoundHandler() {
  return (c: Context) => {
    const requestId = c.get('requestId');
    const path = c.req.path;

    return c.json(
      formatErrorResponse(
        new NotFoundError(`Route not found: ${c.req.method} ${path}`),
        requestId,
        path
      ),
      404
    );
  };
}
