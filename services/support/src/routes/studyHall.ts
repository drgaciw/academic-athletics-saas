import { Hono } from 'hono'
import { z } from 'zod'
import { validateRequest, validateQuery } from '../middleware/validation'
import {
  studyHallCheckInSchema,
  studyHallCheckOutSchema,
  studyHallAttendanceQuerySchema,
} from '../types'
import { studyHallService } from '../services/studyHallService'
import { assertStudentProfileAccess } from '../middleware/studentAccess'

const studyHall = new Hono()

// POST /api/support/study-hall/checkin - Check in to study hall
studyHall.post('/checkin', validateRequest(studyHallCheckInSchema), async (c) => {
  const validatedData = c.get('validatedData') as z.infer<typeof studyHallCheckInSchema>
  await assertStudentProfileAccess(c, validatedData.studentId)

  const attendance = await studyHallService.checkIn(validatedData)

  return c.json({
    message: 'Successfully checked in to study hall',
    attendance,
  }, 201)
})

// POST /api/support/study-hall/checkout - Check out from study hall
studyHall.post('/checkout', validateRequest(studyHallCheckOutSchema), async (c) => {
  const { attendanceId, studentId } = c.get('validatedData') as z.infer<
    typeof studyHallCheckOutSchema
  >

  await assertStudentProfileAccess(c, studentId)
  const attendance = await studyHallService.checkOut(attendanceId, studentId)

  return c.json({
    message: 'Successfully checked out from study hall',
    attendance,
    duration: attendance.duration,
  })
})

// GET /api/support/study-hall/attendance/:studentId - Get attendance records
studyHall.get(
  '/attendance/:studentId',
  validateQuery(studyHallAttendanceQuerySchema),
  async (c) => {
    const studentId = c.req.param('studentId')
    await assertStudentProfileAccess(c, studentId)
    const { limit = 10 } = c.get('validatedQuery') as z.infer<
      typeof studyHallAttendanceQuerySchema
    >

    const records = await studyHallService.getAttendanceRecords(studentId, limit)

    return c.json({
      records,
      count: records.length,
    })
  }
)

// GET /api/support/study-hall/stats/:studentId - Get student stats
studyHall.get('/stats/:studentId', async (c) => {
  const studentId = c.req.param('studentId')
  await assertStudentProfileAccess(c, studentId)

  const stats = await studyHallService.getStudentStats(studentId)

  return c.json(stats)
})

export default studyHall
