/**
 * Error Handling Utilities
 * Provides standardized error classes and helpers for consistent error handling
 */

import { HTTPException } from 'hono/http-exception';
import type { ErrorCategory, ErrorCode, ErrorResponse } from '../types';

/**
 * Custom application error class with error codes and categories
 */
export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly category: ErrorCategory;
  public readonly statusCode: number;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    code: ErrorCode,
    category: ErrorCategory,
    statusCode: number,
    details?: unknown,
    isOperational = true
  ) {
    super(message);
    this.code = code;
    this.category = category;
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = isOperational;

    // Maintains proper stack trace for where error was thrown
    Error.captureStackTrace(this, this.constructor);
    Object.setPrototypeOf(this, AppError.prototype);
  }

  /**
   * Convert error to JSON response format
   */
  toJSON(): ErrorResponse['error'] {
    return {
      code: this.code,
      message: this.message,
      category: this.category,
      details: this.details,
      timestamp: new Date().toISOString(),
    };
  }
}

/**
 * Authentication errors (401)
 */
export class AuthError extends AppError {
  constructor(message = 'Authentication failed', code: ErrorCode = 'AUTH_UNAUTHORIZED', details?: unknown) {
    super(message, code, 'AUTH' as ErrorCategory, 401, details);
  }
}

/**
 * Authorization errors (403)
 */
export class ForbiddenError extends AppError {
  constructor(message = 'Access forbidden', code: ErrorCode = 'AUTH_FORBIDDEN', details?: unknown) {
    super(message, code, 'FORBIDDEN' as ErrorCategory, 403, details);
  }
}

/**
 * Validation errors (400)
 */
export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: unknown) {
    super(message, 'VALIDATION_FAILED', 'VALIDATION' as ErrorCategory, 400, details);
  }
}

/**
 * Not found errors (404)
 */
export class NotFoundError extends AppError {
  constructor(message = 'Resource not found', resource?: string) {
    super(
      message,
      'NOT_FOUND_RESOURCE',
      'NOT_FOUND' as ErrorCategory,
      404,
      resource ? { resource } : undefined
    );
  }
}

/**
 * Conflict errors (409)
 */
export class ConflictError extends AppError {
  constructor(message = 'Resource conflict', code: ErrorCode = 'CONFLICT_DUPLICATE', details?: unknown) {
    super(message, code, 'CONFLICT' as ErrorCategory, 409, details);
  }
}

/**
 * Rate limit errors (429)
 */
export class RateLimitError extends AppError {
  constructor(message = 'Rate limit exceeded', retryAfter?: number) {
    super(
      message,
      'RATE_LIMIT_EXCEEDED',
      'RATE_LIMIT' as ErrorCategory,
      429,
      retryAfter ? { retryAfter } : undefined
    );
  }
}

/**
 * Server errors (500)
 */
export class ServerError extends AppError {
  constructor(message = 'Internal server error', details?: unknown) {
    super(message, 'SERVER_ERROR', 'SERVER' as ErrorCategory, 500, details, false);
  }
}

/**
 * External service errors (502)
 */
export class ExternalServiceError extends AppError {
  constructor(message = 'External service error', service?: string, details?: unknown) {
    super(
      message,
      'EXTERNAL_SERVICE_ERROR',
      'EXTERNAL' as ErrorCategory,
      502,
      { service, ...(typeof details === 'object' && details !== null ? details as Record<string, unknown> : {}) },
      false
    );
  }
}

/**
 * Timeout errors (504)
 */
export class TimeoutError extends AppError {
  constructor(message = 'Request timeout', timeout?: number) {
    super(
      message,
      'SERVER_TIMEOUT',
      'SERVER' as ErrorCategory,
      504,
      timeout ? { timeout } : undefined
    );
  }
}

/**
 * HTTP status code helpers
 */
export const HttpStatus = {
  // Success
  OK: 200,
  CREATED: 201,
  ACCEPTED: 202,
  NO_CONTENT: 204,

  // Redirection
  MOVED_PERMANENTLY: 301,
  FOUND: 302,
  NOT_MODIFIED: 304,

  // Client Errors
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  CONFLICT: 409,
  UNPROCESSABLE_ENTITY: 422,
  TOO_MANY_REQUESTS: 429,

  // Server Errors
  INTERNAL_SERVER_ERROR: 500,
  NOT_IMPLEMENTED: 501,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT: 504,
} as const;

interface HttpExceptionLike extends Error {
  status: number;
}

interface ZodErrorLike extends Error {
  issues?: Array<{
    path?: Array<string | number>;
    message?: string;
    code?: string;
  }>;
}

function isHttpException(error: unknown): error is HttpExceptionLike {
  if (error instanceof HTTPException) {
    return true;
  }
  return (
    error instanceof Error &&
    error.name === 'HTTPException' &&
    typeof (error as { status?: unknown }).status === 'number'
  );
}

function isZodError(error: unknown): error is ZodErrorLike {
  return error instanceof Error && error.name === 'ZodError';
}

function mapHttpExceptionMetadata(
  status: number,
  message: string
): { code: ErrorCode; category: ErrorCategory } {
  switch (status) {
    case 400:
      return {
        code: /json/i.test(message) ? 'INVALID_JSON' : 'BAD_REQUEST',
        category: 'VALIDATION' as ErrorCategory,
      };
    case 401:
      return { code: 'AUTH_UNAUTHORIZED', category: 'AUTH' as ErrorCategory };
    case 403:
      return { code: 'AUTH_FORBIDDEN', category: 'FORBIDDEN' as ErrorCategory };
    case 404:
      return { code: 'NOT_FOUND_RESOURCE', category: 'NOT_FOUND' as ErrorCategory };
    case 409:
      return { code: 'CONFLICT_STATE', category: 'CONFLICT' as ErrorCategory };
    case 413:
      return { code: 'PAYLOAD_TOO_LARGE', category: 'VALIDATION' as ErrorCategory };
    case 429:
      return { code: 'RATE_LIMIT_EXCEEDED', category: 'RATE_LIMIT' as ErrorCategory };
    default:
      if (status >= 500) {
        return { code: 'SERVER_ERROR', category: 'SERVER' as ErrorCategory };
      }
      return { code: 'BAD_REQUEST', category: 'VALIDATION' as ErrorCategory };
  }
}

/**
 * Error response formatter
 * Converts any error into a standardized ErrorResponse format
 */
export function formatErrorResponse(
  error: unknown,
  requestId?: string,
  path?: string
): ErrorResponse {
  const isProd = process.env.NODE_ENV === 'production';

  if (error instanceof AppError) {
    const json = error.toJSON();
    const shouldSanitize = !error.isOperational && error.statusCode >= 500 && isProd;

    return {
      success: false,
      error: {
        code: json.code,
        message: shouldSanitize ? 'An unexpected error occurred' : json.message,
        category: json.category,
        ...(shouldSanitize ? {} : json.details !== undefined ? { details: json.details } : {}),
        timestamp: json.timestamp,
        requestId,
        path,
      },
    };
  }

  if (isHttpException(error)) {
    const status = error.status;
    const rawMessage = error.message || 'Request failed';
    const { code, category } = mapHttpExceptionMetadata(status, rawMessage);
    const shouldSanitize = status >= 500 && isProd;

    return {
      success: false,
      error: {
        code,
        message: shouldSanitize ? 'An unexpected error occurred' : rawMessage,
        category,
        timestamp: new Date().toISOString(),
        requestId,
        path,
      },
    };
  }

  if (error instanceof SyntaxError) {
    return {
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON in request body',
        category: 'VALIDATION' as ErrorCategory,
        timestamp: new Date().toISOString(),
        requestId,
        path,
      },
    };
  }

  if (isZodError(error)) {
    const details = Array.isArray(error.issues)
      ? error.issues.map((issue) => ({
          path: Array.isArray(issue.path) ? issue.path.join('.') : '',
          message: issue.message,
          code: issue.code,
        }))
      : undefined;

    return {
      success: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Validation failed',
        category: 'VALIDATION' as ErrorCategory,
        ...(details !== undefined ? { details } : {}),
        timestamp: new Date().toISOString(),
        requestId,
        path,
      },
    };
  }

  // Handle standard Error objects (never expose stack; sanitize message in production)
  if (error instanceof Error) {
    return {
      success: false,
      error: {
        code: 'SERVER_ERROR',
        message: isProd
          ? 'An unexpected error occurred'
          : error.message || 'An unexpected error occurred',
        category: 'SERVER' as ErrorCategory,
        timestamp: new Date().toISOString(),
        requestId,
        path,
      },
    };
  }

  // Handle unknown error types
  return {
    success: false,
    error: {
      code: 'SERVER_ERROR',
      message: 'An unexpected error occurred',
      category: 'SERVER' as ErrorCategory,
      timestamp: new Date().toISOString(),
      requestId,
      path,
    },
  };
}

/**
 * Check if error is operational (expected) or programming error
 */
export function isOperationalError(error: unknown): boolean {
  if (error instanceof AppError) {
    return error.isOperational;
  }
  if (isHttpException(error)) {
    return error.status < 500;
  }
  if (error instanceof SyntaxError || isZodError(error)) {
    return true;
  }
  return false;
}

/**
 * Get HTTP status code from error
 */
export function getStatusCode(error: unknown): number {
  if (error instanceof AppError) {
    return error.statusCode;
  }
  if (isHttpException(error)) {
    return error.status;
  }
  if (error instanceof SyntaxError || isZodError(error)) {
    return HttpStatus.BAD_REQUEST;
  }
  return HttpStatus.INTERNAL_SERVER_ERROR;
}

/**
 * Error category helpers
 */
export const ErrorCategories = {
  isAuthError: (error: unknown): boolean =>
    error instanceof AppError && error.category === 'AUTH',

  isValidationError: (error: unknown): boolean =>
    error instanceof AppError && error.category === 'VALIDATION',

  isNotFoundError: (error: unknown): boolean =>
    error instanceof AppError && error.category === 'NOT_FOUND',

  isServerError: (error: unknown): boolean =>
    error instanceof AppError && error.category === 'SERVER',

  isExternalError: (error: unknown): boolean =>
    error instanceof AppError && error.category === 'EXTERNAL',

  isRateLimitError: (error: unknown): boolean =>
    error instanceof AppError && error.category === 'RATE_LIMIT',
} as const;
