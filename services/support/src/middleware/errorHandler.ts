import { Context, MiddlewareHandler } from 'hono'
import {
  AppError as ApiAppError,
  type ErrorCategory,
  type ErrorCode,
} from '@aah/api-utils'
import { ErrorResponse } from '../types'

function categoryForStatusCode(statusCode: number): ErrorCategory {
  if (statusCode === 401) return 'AUTH' as ErrorCategory
  if (statusCode === 403) return 'FORBIDDEN' as ErrorCategory
  if (statusCode === 404) return 'NOT_FOUND' as ErrorCategory
  if (statusCode === 409) return 'CONFLICT' as ErrorCategory
  if (statusCode === 429) return 'RATE_LIMIT' as ErrorCategory
  if (statusCode >= 400 && statusCode < 500) return 'VALIDATION' as ErrorCategory
  return 'SERVER' as ErrorCategory
}

export class AppError extends ApiAppError {
  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: any
  ) {
    super(
      message,
      code as ErrorCode,
      categoryForStatusCode(statusCode),
      statusCode,
      details,
      statusCode < 500
    )
    this.name = 'AppError'
    Object.setPrototypeOf(this, AppError.prototype)
  }
}

export const errorHandler: MiddlewareHandler = async (c, next) => {
  try {
    await next()
  } catch (error) {
    console.error('Error occurred:', error)

    const requestId = c.req.header('x-request-id') || crypto.randomUUID()

    if (error instanceof AppError) {
      const response: ErrorResponse = {
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
          timestamp: new Date().toISOString(),
          requestId,
        },
      }
      return c.json(response, error.statusCode as 400)
    }

    // Handle unexpected errors
    const response: ErrorResponse = {
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
        timestamp: new Date().toISOString(),
        requestId,
      },
    }
    return c.json(response, 500)
  }
}

export const notFoundHandler = (c: Context) => {
  const response: ErrorResponse = {
    error: {
      code: 'NOT_FOUND',
      message: 'Resource not found',
      timestamp: new Date().toISOString(),
      requestId: c.req.header('x-request-id') || crypto.randomUUID(),
    },
  }
  return c.json(response, 404)
}
