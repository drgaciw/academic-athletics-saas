import { Hono } from 'hono'
import { z } from 'zod'
import { validateRequest } from '../middleware/validation'
import {
  workshopRegistrationSchema,
  cancelWorkshopRegistrationSchema,
} from '../types'
import { workshopService } from '../services/workshopService'
import { assertStudentProfileAccess } from '../middleware/studentAccess'

const workshop = new Hono()

// POST /api/support/workshop/register - Register for a workshop
workshop.post('/register', validateRequest(workshopRegistrationSchema), async (c) => {
  const validatedData = c.get('validatedData') as z.infer<typeof workshopRegistrationSchema>
  await assertStudentProfileAccess(c, validatedData.studentId)

  const registration = await workshopService.registerForWorkshop(validatedData)

  return c.json({
    message: 'Successfully registered for workshop',
    registration,
  }, 201)
})

// DELETE /api/support/workshop/:registrationId - Cancel workshop registration
workshop.delete(
  '/:registrationId',
  validateRequest(cancelWorkshopRegistrationSchema),
  async (c) => {
    const registrationId = c.req.param('registrationId')
    const { studentId } = c.get('validatedData') as z.infer<
      typeof cancelWorkshopRegistrationSchema
    >

    await assertStudentProfileAccess(c, studentId)
    const registration = await workshopService.cancelRegistration(registrationId, studentId)

    return c.json({
      message: 'Workshop registration cancelled successfully',
      registration,
    })
  }
)

// GET /api/support/workshop/available - Get available workshops
workshop.get('/available', async (c) => {
  const workshops = await workshopService.getAvailableWorkshops()

  return c.json({
    workshops,
    count: workshops.length,
  })
})

// GET /api/support/workshop/registrations/:studentId - Get student registrations
workshop.get('/registrations/:studentId', async (c) => {
  const studentId = c.req.param('studentId')
  await assertStudentProfileAccess(c, studentId)

  const registrations = await workshopService.getStudentRegistrations(studentId)

  return c.json({
    registrations,
    count: registrations.length,
  })
})

export default workshop
