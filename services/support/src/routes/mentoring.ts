import { Hono } from 'hono'
import { z } from 'zod'
import { validateRequest, validateQuery } from '../middleware/validation'
import {
  mentorMatchesQuerySchema,
  scheduleMentoringSessionSchema,
  cancelMentoringSessionSchema,
} from '../types'
import { mentoringService } from '../services/mentoringService'
import { assertStudentProfileAccess } from '../middleware/studentAccess'

const mentoring = new Hono()

// GET /api/support/mentoring/matches/:studentId - Get mentor matches for a student
mentoring.get('/matches/:studentId', async (c) => {
  const studentId = c.req.param('studentId')
  await assertStudentProfileAccess(c, studentId)

  const matches = await mentoringService.getMentorMatches(studentId)

  return c.json({
    matches,
    count: matches.length,
  })
})

// GET /api/support/mentoring/matches - Alternative endpoint without param
mentoring.get('/matches', validateQuery(mentorMatchesQuerySchema), async (c) => {
  const { studentId } = c.get('validatedQuery') as z.infer<typeof mentorMatchesQuerySchema>

  await assertStudentProfileAccess(c, studentId)
  const matches = await mentoringService.getMentorMatches(studentId)

  return c.json({
    matches,
    count: matches.length,
  })
})

// POST /api/support/mentoring/session - Schedule a mentoring session
mentoring.post('/session', validateRequest(scheduleMentoringSessionSchema), async (c) => {
  const validatedData = c.get('validatedData') as z.infer<
    typeof scheduleMentoringSessionSchema
  >
  await assertStudentProfileAccess(c, validatedData.menteeId)

  const session = await mentoringService.scheduleSession(validatedData)

  return c.json({
    message: 'Mentoring session scheduled successfully',
    session,
  }, 201)
})

// DELETE /api/support/mentoring/session/:sessionId - Cancel a mentoring session
mentoring.delete(
  '/session/:sessionId',
  validateRequest(cancelMentoringSessionSchema),
  async (c) => {
    const sessionId = c.req.param('sessionId')
    const { userId } = c.get('validatedData') as z.infer<
      typeof cancelMentoringSessionSchema
    >

    // API historically names this userId; values are studentProfile ids (see menteeId).
    await assertStudentProfileAccess(c, userId)
    const session = await mentoringService.cancelSession(sessionId, userId)

    return c.json({
      message: 'Mentoring session cancelled successfully',
      session,
    })
  }
)

// GET /api/support/mentoring/sessions/:userId - Get mentoring sessions for a user
mentoring.get('/sessions/:userId', async (c) => {
  const userId = c.req.param('userId')
  await assertStudentProfileAccess(c, userId)

  const sessions = await mentoringService.getSessions(userId)

  return c.json({
    sessions,
    count: sessions.length,
  })
})

export default mentoring
