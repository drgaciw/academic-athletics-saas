import { Hono } from 'hono'
import { z } from 'zod'
import { getUser } from '@aah/auth'
import { getPusherInstance } from '../lib/pusher'

const app = new Hono()

const STAFF_ROLES = new Set(['ADMIN', 'COMPLIANCE', 'COACH', 'STAFF', 'ADVISOR'])

const authSchema = z.object({
  socket_id: z.string().min(1),
  channel_name: z.string().min(1),
})

app.post('/auth', async (c) => {
  const user = getUser(c)
  const rawBody = await c.req.json()
  const parsed = authSchema.safeParse(rawBody)
  if (!parsed.success) {
    return c.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Invalid socket_id or channel_name' } },
      400
    )
  }

  const { socket_id, channel_name } = parsed.data
  const role = String(user.role ?? '').toUpperCase()
  const isStaff = STAFF_ROLES.has(role)

  const allowed =
    (channel_name === 'private-alerts-priority' && isStaff) ||
    (channel_name.startsWith('private-student-') &&
      (isStaff ||
        channel_name === `private-student-${user.userId}` ||
        channel_name === `private-student-${user.clerkId}`))

  if (!allowed) {
    return c.json(
      { error: { code: 'FORBIDDEN', message: 'Not authorized for this channel' } },
      403
    )
  }

  const pusher = getPusherInstance()
  if (!pusher) {
    return c.json(
      { error: { code: 'SERVICE_UNAVAILABLE', message: 'Pusher is not configured' } },
      503
    )
  }

  const authResponse = pusher.authorizeChannel(socket_id, channel_name)
  return c.json(authResponse)
})

export default app
