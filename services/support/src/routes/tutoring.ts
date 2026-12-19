import { Hono } from 'hono'
import { z } from 'zod'
import { validateRequest, validateQuery } from '../middleware/validation'
import {
  bookTutoringSchema,
  tutoringAvailabilitySchema,
  cancelTutoringSchema,
} from '../types'
import { tutoringService } from '../services/tutoringService'
import { assertStudentProfileAccess } from '../middleware/studentAccess'

const tutoring = new Hono()

// POST /api/support/tutoring/book - Book a tutoring session
tutoring.post('/book', validateRequest(bookTutoringSchema), async (c) => {
  const validatedData = c.get('validatedData') as z.infer<typeof bookTutoringSchema>
  await assertStudentProfileAccess(c, validatedData.studentId)

  const session = await tutoringService.bookSession(validatedData)

  return c.json({
    message: 'Tutoring session booked successfully',
    session,
  }, 201)
})

// GET /api/support/tutoring/availability - Check tutor availability
tutoring.get('/availability', validateQuery(tutoringAvailabilitySchema), async (c) => {
  const params = c.get('validatedQuery') as z.infer<typeof tutoringAvailabilitySchema>

  const availability = await tutoringService.getTutorAvailability(params)

  return c.json({
    availability,
    count: availability.length,
  })
})

// GET /api/support/tutoring/sessions/:studentId - Get student's tutoring sessions
tutoring.get('/sessions/:studentId', async (c) => {
  const studentId = c.req.param('studentId')
  await assertStudentProfileAccess(c, studentId)

  const sessions = await tutoringService.getStudentSessions(studentId)

  return c.json({
    sessions,
    count: sessions.length,
  })
})

// DELETE /api/support/tutoring/:sessionId - Cancel a tutoring session
tutoring.delete('/:sessionId', validateRequest(cancelTutoringSchema), async (c) => {
  const sessionId = c.req.param('sessionId')
  const { studentId } = c.get('validatedData') as z.infer<typeof cancelTutoringSchema>

  await assertStudentProfileAccess(c, studentId)
  const session = await tutoringService.cancelSession(sessionId, studentId)

  return c.json({
    message: 'Tutoring session cancelled successfully',
    session,
  })
})

export default tutoring
