import { Hono } from 'hono'

jest.mock('@aah/database', () => ({
  prisma: {
    aIFeedback: {
      create: jest.fn(),
    },
  },
}))

jest.mock('../../services/studentEligibilityContext', () => ({
  resolveDbUserId: jest.fn(),
}))

import { feedbackRouter } from '../feedback'
import { resolveDbUserId } from '../../services/studentEligibilityContext'

const { prisma } = jest.requireMock('@aah/database') as {
  prisma: {
    aIFeedback: { create: jest.Mock }
  }
}

const mockResolveDbUserId = resolveDbUserId as jest.MockedFunction<typeof resolveDbUserId>

describe('POST /api/ai/feedback', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    prisma.aIFeedback.create.mockResolvedValue({ id: 'fb-1' })
  })

  it('derives userId from c.get("user") and resolves Clerk ID to Prisma User.id, ignoring spoofed X-User-Id', async () => {
    mockResolveDbUserId.mockResolvedValue('db-user-42')

    const app = new Hono()
    app.use('*', async (c, next) => {
      c.set('user' as never, { clerkId: 'clerk_real_42', role: 'STUDENT' } as never)
      await next()
    })
    app.route('/', feedbackRouter)

    const res = await app.request('/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': 'spoofed-user-999',
      },
      body: JSON.stringify({
        messageId: 'msg-1',
        conversationId: 'conv-1',
        rating: 5,
        feedbackType: 'helpful',
        comment: 'Great response',
      }),
    })

    expect(res.status).toBe(200)
    expect(mockResolveDbUserId).toHaveBeenCalledWith('clerk_real_42')
    expect(prisma.aIFeedback.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'db-user-42',
        messageId: 'msg-1',
        conversationId: 'conv-1',
        rating: 5,
      }),
    })
  })

  it('returns 401 when c.get("user") is missing even if raw X-User-Id header is sent', async () => {
    const app = new Hono().route('/', feedbackRouter)

    const res = await app.request('/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': 'spoofed-header-only',
      },
      body: JSON.stringify({
        messageId: 'msg-1',
        conversationId: 'conv-1',
        rating: 4,
        feedbackType: 'helpful',
      }),
    })

    expect(res.status).toBe(401)
    expect(prisma.aIFeedback.create).not.toHaveBeenCalled()
  })

  it('returns 404 when authenticated user cannot be resolved to a Prisma User', async () => {
    mockResolveDbUserId.mockResolvedValue(null)

    const app = new Hono()
    app.use('*', async (c, next) => {
      c.set('user' as never, { userId: 'clerk_unknown', role: 'STUDENT' } as never)
      await next()
    })
    app.route('/', feedbackRouter)

    const res = await app.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messageId: 'msg-1',
        conversationId: 'conv-1',
        rating: 3,
        feedbackType: 'other',
      }),
    })

    expect(res.status).toBe(404)
    expect(prisma.aIFeedback.create).not.toHaveBeenCalled()
  })
})
