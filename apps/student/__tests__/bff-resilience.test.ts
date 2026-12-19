const mockAuth = jest.fn()
const mockCurrentUser = jest.fn()

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
  currentUser: () => mockCurrentUser(),
}))

const mockFetch = jest.fn()
global.fetch = mockFetch as typeof fetch

import { POST as chatPost } from '../app/api/ai/chat/route'
import { GET as supportGet } from '../app/api/support/[...path]/route'

describe('Student BFF resilience (upstream network & timeout errors)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockAuth.mockResolvedValue({ userId: 'user_123', getToken: async () => 'tok' })
    mockCurrentUser.mockResolvedValue({ publicMetadata: { role: 'STUDENT' } })
  })

  it('returns 502 JSON when AI service fetch fails', async () => {
    mockFetch.mockRejectedValueOnce(new Error('ECONNREFUSED'))
    const req = new Request('http://localhost/student/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hello' }),
    })
    const res = await chatPost(req as never)
    expect(res.status).toBe(502)
  })

  it('returns 504 JSON when AI service times out', async () => {
    const err = new Error('The operation timed out')
    err.name = 'TimeoutError'
    mockFetch.mockRejectedValueOnce(err)
    const req = new Request('http://localhost/student/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hello' }),
    })
    const res = await chatPost(req as never)
    expect(res.status).toBe(504)
  })

  it('returns 502 JSON when Support service fetch fails', async () => {
    mockFetch.mockRejectedValueOnce(new Error('ECONNREFUSED'))
    const req = new Request('http://localhost/student/api/support/tutoring/tutors')
    const res = await supportGet(req as never, {
      params: Promise.resolve({ path: ['tutoring', 'tutors'] }),
    })
    expect(res.status).toBe(502)
  })
})
