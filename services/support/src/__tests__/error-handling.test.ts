import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Hono } from 'hono'
import { createErrorHandler, ConflictError, NotFoundError } from '@aah/api-utils'

describe('Support service error handler', () => {
  it('wires createErrorHandler/getStatusCode in services/support/src/index.ts so 4xx AppErrors are not turned into 500', () => {
    const src = readFileSync(resolve(__dirname, '../index.ts'), 'utf8')
    expect(src).toMatch(/createErrorHandler|getStatusCode|errorHandler/)
    expect(src).toContain('shouldStartNodeServer')
  })

  it('returns 409 and 404 for ConflictError and NotFoundError via createErrorHandler', async () => {
    const app = new Hono()
    app.onError(createErrorHandler())
    app.get('/conflict', () => {
      throw new ConflictError('Already registered')
    })
    app.get('/missing', () => {
      throw new NotFoundError('Tutor not found')
    })

    expect((await app.request('/conflict')).status).toBe(409)
    expect((await app.request('/missing')).status).toBe(404)
  })
})
