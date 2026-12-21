/**
 * Roles Routes
 * Handles user roles and permissions endpoints
 */

import { Hono } from 'hono'
import { getUser } from '@aah/auth'
import {
  successResponse,
  NotFoundError,
} from '@aah/api-utils'
import { prisma } from '@aah/database'
import { assertUserAccess } from '../middleware/userAccess'
import { getPermissionsForPrismaRole } from '../utils/roleMapping'

const roles = new Hono()

// =============================================================================
// ROUTES
// =============================================================================

/**
 * GET /api/user/roles/:id
 * Get user roles and permissions
 * 
 * Authorization:
 * - Users can access their own roles
 * - Students cannot access anyone else's roles
 * - Other roles need the user:read permission
 */
roles.get('/:id', async (c) => {
  const userId = c.req.param('id')
  const correlationId = c.get('correlationId')

  await assertUserAccess(c, userId, 'user:read')

  // Fetch user from database
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      email: true,
      firstName: true,
      lastName: true,
    },
  })

  if (!user) {
    throw new NotFoundError('User not found', 'user')
  }

  // Get permissions for user's role
  const permissions = getPermissionsForPrismaRole(user.role)

  return c.json(successResponse({
    userId: user.id,
    role: user.role,
    permissions,
    user: {
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
    },
  }, correlationId))
})

/**
 * GET /api/user/roles
 * Get current user's roles and permissions
 */
roles.get('/', async (c) => {
  const currentUser = getUser(c)
  const correlationId = c.get('correlationId')

  // Fetch current user from database
  const user = await prisma.user.findUnique({
    where: { id: currentUser.userId },
    select: {
      id: true,
      role: true,
      email: true,
      firstName: true,
      lastName: true,
    },
  })

  if (!user) {
    throw new NotFoundError('User not found', 'user')
  }

  // Get permissions for user's role
  const permissions = getPermissionsForPrismaRole(user.role)

  return c.json(successResponse({
    userId: user.id,
    role: user.role,
    permissions,
    user: {
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
    },
  }, correlationId))
})

export default roles
