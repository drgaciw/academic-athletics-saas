import { NextRequest } from 'next/server'
import { forwardRequest } from '../routeHandler'

describe('forwardRequest non-JSON and 204 passthrough', () => {
  const originalFetch = global.fetch

  afterEach(() => {
    global.fetch = originalFetch
    jest.restoreAllMocks()
  })

  it('passes through text/plain responses without JSON-stringifying them', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      new Response('hello plain text', {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    )

    const req = new NextRequest('http://localhost:3000/api/compliance/export')
    const res = await forwardRequest('http://localhost:3003', '/api/compliance/export', req, null)

    expect(res.status).toBe(200)
    expect(await res.text()).toBe('hello plain text')
  })

  it('returns empty 204 response cleanly when upstream returns 204 No Content', async () => {
    global.fetch = jest.fn().mockResolvedValue(new Response(null, { status: 204 }))

    const req = new NextRequest('http://localhost:3000/api/compliance/ack', { method: 'DELETE' })
    const res = await forwardRequest('http://localhost:3003', '/api/compliance/ack', req, null)

    expect(res.status).toBe(204)
  })
})
