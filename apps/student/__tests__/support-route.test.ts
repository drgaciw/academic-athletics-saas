const mockAuth = jest.fn()
const mockCurrentUser = jest.fn()

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
  currentUser: () => mockCurrentUser(),
}))

const mockFetch = jest.fn()
global.fetch = mockFetch as typeof fetch

import { GET, POST, DELETE } from '../app/api/support/[...path]/route'

describe('/api/support/[...path] (student BFF)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    process.env.SUPPORT_SERVICE_URL = 'http://support.test'
    mockAuth.mockResolvedValue({ userId: null, getToken: jest.fn() })
    mockCurrentUser.mockResolvedValue(null)
    mockFetch.mockResolvedValue({
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => ({ success: true }),
    })
  })

  it('returns 401 with Cache-Control: no-store when unauthenticated', async () => {
    const req = new Request('http://localhost/api/support/tutoring/availability')
    const res = await GET(req as never, {
      params: Promise.resolve({ path: ['tutoring', 'availability'] }),
    })

    expect(res.status).toBe(401)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('mints and forwards a Clerk bearer token with redirect: manual and Cache-Control: no-store', async () => {
    const getToken = jest.fn().mockResolvedValue('clerk-token')
    mockAuth.mockResolvedValue({ userId: 'user_123', getToken })
    mockCurrentUser.mockResolvedValue({ publicMetadata: { role: 'STUDENT' } })

    const req = new Request('http://localhost/api/support/tutoring/availability?date=2026-06-10')
    const res = await GET(req as never, {
      params: Promise.resolve({ path: ['tutoring', 'availability'] }),
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(getToken).toHaveBeenCalled()
    expect(mockFetch).toHaveBeenCalledWith(
      'http://support.test/api/support/tutoring/availability?date=2026-06-10',
      expect.objectContaining({
        method: 'GET',
        redirect: 'manual',
        headers: expect.objectContaining({
          Authorization: 'Bearer clerk-token',
          'X-User-Id': 'user_123',
          'X-User-Role': 'STUDENT',
        }),
      })
    )
  })

  it('prefers Clerk session token over spoofed client Authorization header', async () => {
    const getToken = jest.fn().mockResolvedValue('trusted-clerk-token')
    mockAuth.mockResolvedValue({ userId: 'user_123', getToken })
    mockCurrentUser.mockResolvedValue({ publicMetadata: { role: 'STUDENT' } })

    const req = new Request('http://localhost/api/support/workshop/register', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer attacker-spoofed-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ workshopId: 'workshop-1' }),
    })
    const res = await POST(req as never, {
      params: Promise.resolve({ path: ['workshop', 'register'] }),
    })

    expect(res.status).toBe(200)
    expect(getToken).toHaveBeenCalled()
    expect(mockFetch).toHaveBeenCalledWith(
      'http://support.test/api/support/workshop/register',
      expect.objectContaining({
        method: 'POST',
        redirect: 'manual',
        body: JSON.stringify({ workshopId: 'workshop-1' }),
        headers: expect.objectContaining({
          Authorization: 'Bearer trusted-clerk-token',
          'Content-Type': 'application/json',
        }),
      })
    )
  })

  it('rejects path traversal segments with 400 and Cache-Control: no-store without calling fetch', async () => {
    mockAuth.mockResolvedValue({ userId: 'user_123', getToken: jest.fn().mockResolvedValue('tok') })
    mockCurrentUser.mockResolvedValue({ publicMetadata: { role: 'STUDENT' } })

    for (const badPath of [['..', 'admin'], ['%2e%2e'], ['foo?bar=1'], [''], []]) {
      const req = new Request('http://localhost/api/support/bad')
      const res = await GET(req as never, {
        params: Promise.resolve({ path: badPath }),
      })

      expect(res.status).toBe(400)
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('handles 204 No Content cleanly without JSON parse crash and sets Cache-Control: no-store', async () => {
    mockAuth.mockResolvedValue({ userId: 'user_123', getToken: jest.fn().mockResolvedValue('tok') })
    mockCurrentUser.mockResolvedValue({ publicMetadata: { role: 'STUDENT' } })
    mockFetch.mockResolvedValueOnce({
      status: 204,
      headers: new Headers(),
      json: jest.fn().mockRejectedValue(new Error('should not call json on 204')),
    })

    const req = new Request('http://localhost/api/support/booking/123', { method: 'DELETE' })
    const res = await DELETE(req as never, {
      params: Promise.resolve({ path: ['booking', '123'] }),
    })

    expect(res.status).toBe(204)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})
