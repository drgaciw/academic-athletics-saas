import { GET } from '../route'

jest.mock('@/lib/services', () => ({
  getServiceUrl: () => 'http://localhost:3003',
}))

describe('GET /api/cron/regulation-check', () => {
  const originalEnv = { ...process.env }
  const originalFetch = global.fetch

  beforeEach(() => {
    delete process.env.CRON_SECRET
    delete process.env.REGULATION_CRON_SECRET
    global.fetch = jest.fn()
  })

  afterEach(() => {
    process.env = { ...originalEnv }
    global.fetch = originalFetch
    jest.restoreAllMocks()
  })

  it('ignores empty-string CRON_SECRET and accepts REGULATION_CRON_SECRET', async () => {
    process.env.CRON_SECRET = ''
    process.env.REGULATION_CRON_SECRET = 'valid-reg-secret'
    global.fetch = jest.fn().mockResolvedValue({
      status: 200,
      text: async () => JSON.stringify({ success: true }),
    })

    const req = new Request('http://localhost:3000/api/cron/regulation-check', {
      headers: { Authorization: 'Bearer valid-reg-secret' },
    })
    const res = await GET(req)

    expect(res.status).toBe(200)
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:3003/internal/cron/regulation-check',
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Regulation-Cron-Secret': 'valid-reg-secret',
        }),
      })
    )
  })

  it('returns 502 JSON when compliance service fetch fails', async () => {
    process.env.REGULATION_CRON_SECRET = 'valid-reg-secret'
    global.fetch = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'))

    const req = new Request('http://localhost:3000/api/cron/regulation-check', {
      headers: { Authorization: 'Bearer valid-reg-secret' },
    })
    const res = await GET(req)

    expect(res.status).toBe(502)
  })
})
