import { timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json')
  function send(status: number, body: Record<string, unknown>) {
    res.statusCode = status
    res.end(JSON.stringify(body))
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return send(405, { error: 'POST required' })
  }
  const key = process.env.REGULATION_CRON_SECRET?.trim()
  if (!key) return send(503, { error: 'Cron is not configured' })
  const header = req.headers['x-regulation-cron-secret']
  const actual = Buffer.from(typeof header === 'string' ? header : '')
  const expected = Buffer.from(key)
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return send(401, { error: 'Unauthorized' })
  }
  if (!process.env.DATABASE_URL?.trim()) {
    return send(503, { error: 'Database is not configured' })
  }
  try {
    const { runAllRegulationChecks } = await import('../src/regulation/service')
    const { sourcesChecked, changesCreated, errors } = await runAllRegulationChecks()
    const success = sourcesChecked > 0 && errors.length === 0
    const result = { success, sourcesChecked, changesCreated, failedSources: errors.length }
    console.info('Regulation check summary', result)
    send(success ? 200 : 502, result)
  } catch {
    console.error('Regulation check failed before completion')
    send(500, { error: 'Regulation check failed' })
  }
}
