/**
 * Profile Routes
 * Handles user profile management endpoints
 */

import { Hono } from 'hono'
import { getUser } from '@aah/auth'
import {
  successResponse,
  errorResponse,
  validateRequest,
  CommonSchemas,
  NotFoundError,
} from '@aah/api-utils'
import { prisma } from '@aah/database'
import { z } from 'zod'
import { assertUserAccess } from '../middleware/userAccess'

const profile = new Hono()

// =============================================================================
// SCHEMAS
// =============================================================================

const updateProfileSchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  email: CommonSchemas.email.optional(),
})

type UpdateProfileInput = z.infer<typeof updateProfileSchema>

// =============================================================================
// ROUTES
// =============================================================================

/**
 * GET /api/user/profile/:id
 * Get user profile by ID
 * 
 * Authorization:
 * - Users can access their own profile
 * - Students cannot access anyone else's profile
 * - Other roles need the user:read permission
 */
profile.get('/:id', async (c) => {
  const userId = c.req.param('id')
  const correlationId = c.get('correlationId')

  await assertUserAccess(c, userId, 'user:read')

  // Fetch user profile from database
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      studentProfile: true,
    },
  })

  if (!user) {
    throw new NotFoundError('User profile not found', 'user')
  }

  // Return user profile (exclude sensitive data)
  const { clerkId, ...userProfile } = user

  return c.json(successResponse(userProfile, correlationId))
})

/**
 * PUT /api/user/profile/:id
 * Update user profile
 * 
 * Authorization:
 * - Users can update their own profile
 * - Updating anyone else's profile needs the user:write permission (admins only)
 */
profile.put(
  '/:id',
  validateRequest(updateProfileSchema, 'json'),
  async (c) => {
    const userId = c.req.param('id')
    const correlationId = c.get('correlationId')
    const validatedData = c.get('validated_json') as UpdateProfileInput

    await assertUserAccess(c, userId, 'user:write')

    // Check if user exists
    const existingUser = await prisma.user.findUnique({
      where: { id: userId },
    })

    if (!existingUser) {
      throw new NotFoundError('User not found', 'user')
    }

    // Update user profile
    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: validatedData,
      include: {
        studentProfile: true,
      },
    })

    // Return updated profile (exclude sensitive data)
    const { clerkId, ...userProfile } = updatedUser

    return c.json(successResponse(userProfile, correlationId))
  }
)

/**
 * GET /api/user/profile
 * Get current user's profile
 */
profile.get('/', async (c) => {
  const currentUser = getUser(c)
  const correlationId = c.get('correlationId')

  // Fetch current user's profile
  const user = await prisma.user.findUnique({
    where: { id: currentUser.userId },
    include: {
      studentProfile: true,
    },
  })

  if (!user) {
    throw new NotFoundError('User profile not found', 'user')
  }

  // Return user profile (exclude sensitive data)
  const { clerkId, ...userProfile } = user

  return c.json(successResponse(userProfile, correlationId))
})

export default profile
