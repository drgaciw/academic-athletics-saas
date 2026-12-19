import { Hono, type Context } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { prisma } from '@aah/database'
import { FeedbackSchema } from '../types'
import { resolveDbUserId } from '../services/studentEligibilityContext'

type AuthenticatedUserContext = {
  id?: string
  userId?: string
  clerkId?: string
  role?: string
}

function getAuthenticatedExternalUserId(c: Context): string | undefined {
  const authUser = c.get('user') as AuthenticatedUserContext | undefined
  if (!authUser || typeof authUser !== 'object') {
    return undefined
  }
  return authUser.userId || authUser.id || authUser.clerkId
}

export const feedbackRouter = new Hono()

/**
 * POST /api/ai/feedback - Submit AI feedback
 */
feedbackRouter.post('/', zValidator('json', FeedbackSchema), async (c) => {
  try {
    const feedback = c.req.valid('json')
    const externalUserId = getAuthenticatedExternalUserId(c)

    if (!externalUserId) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Authenticated user required' } }, 401)
    }

    const dbUserId = await resolveDbUserId(externalUserId)
    if (!dbUserId) {
      return c.json({ error: { code: 'USER_NOT_FOUND', message: 'User not found' } }, 404)
    }

    await prisma.aIFeedback.create({
      data: {
        userId: dbUserId,
        messageId: feedback.messageId,
        conversationId: feedback.conversationId,
        rating: feedback.rating,
        feedbackType: feedback.feedbackType,
        comment: feedback.comment,
      },
    })

    return c.json({ success: true, message: 'Feedback submitted' })
  } catch (error) {
    console.error('Feedback submission error:', error)
    return c.json(
      {
        error: {
          code: 'FEEDBACK_ERROR',
          message: 'Failed to submit feedback',
        },
      },
      500
    )
  }
})
