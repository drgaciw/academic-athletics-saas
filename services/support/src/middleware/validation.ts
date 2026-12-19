import { Context, MiddlewareHandler, Next } from 'hono'
import { z, ZodSchema } from 'zod'
import { AppError } from './errorHandler'

export const validateRequest = (schema: ZodSchema): MiddlewareHandler => {
  return async (c: Context, next: Next) => {
    let body: unknown
    try {
      body = await c.req.json()
    } catch {
      throw new AppError(400, 'INVALID_JSON', 'Invalid JSON request body')
    }

    try {
      const validatedData = schema.parse(body)
      c.set('validatedData', validatedData)
      await next()
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Invalid request data',
          error.issues
        )
      }
      throw error
    }
  }
}

export const validateQuery = (schema: ZodSchema): MiddlewareHandler => {
  return async (c: Context, next: Next) => {
    try {
      const query = c.req.query()
      const validatedData = schema.parse(query)
      c.set('validatedQuery', validatedData)
      await next()
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Invalid query parameters',
          error.issues
        )
      }
      throw error
    }
  }
}

declare module 'hono' {
  interface ContextVariableMap {
    validatedData: unknown
    validatedQuery: unknown
  }
}
