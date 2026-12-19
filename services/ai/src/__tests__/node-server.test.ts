import { Hono } from 'hono'
import { startNodeServer, shouldStartNodeServer } from '@aah/api-utils'

describe('startNodeServer helper', () => {
  it('skips auto-starting under Jest or Vercel serverless', () => {
    expect(shouldStartNodeServer({ JEST_WORKER_ID: '1' })).toBe(false)
    expect(shouldStartNodeServer({ VERCEL: '1' })).toBe(false)
    expect(shouldStartNodeServer({ NODE_ENV: 'development' })).toBe(true)
  })

  it('binds a real HTTP listener when forceStart is true and serves Hono routes', async () => {
    const app = new Hono()
    app.get('/health', (c) => c.json({ ok: true }))
    app.post('/echo', async (c) => c.json({ received: await c.req.json() }))

    const server = startNodeServer(app.fetch, 0, { forceStart: true })
    expect(server).not.toBeNull()

    try {
      await new Promise<void>((resolve) => server!.once('listening', () => resolve()))
      const addr = server!.address()
      expect(addr && typeof addr === 'object').toBe(true)
      const port = (addr as { port: number }).port

      const getRes = await fetch(`http://127.0.0.1:${port}/health`)
      expect(getRes.status).toBe(200)
      expect(await getRes.json()).toEqual({ ok: true })

      const postRes = await fetch(`http://127.0.0.1:${port}/echo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hello: 'clef-2' }),
      })
      expect(postRes.status).toBe(200)
      expect(await postRes.json()).toEqual({ received: { hello: 'clef-2' } })
    } finally {
      await new Promise<void>((resolve) => server!.close(() => resolve()))
    }
  })
})
