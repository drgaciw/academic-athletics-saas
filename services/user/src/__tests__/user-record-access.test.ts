/**
 * Runs requests through the real service app (auth middleware, ownership
 * check, error handler). Only Clerk token verification and the database are
 * faked.
 */

const user = (id: string, role: string) => ({
  id,
  clerkId: `clerk-${id}`,
  role,
  email: `${id}@example.edu`,
  firstName: id,
  lastName: 'Test',
  studentProfile: role === 'STUDENT' ? { id: `profile-${id}`, gpa: 3.1 } : null,
})

const users = [
  user('student-a', 'STUDENT'),
  user('student-b', 'STUDENT'),
  user('admin', 'ADMIN'),
  user('coach', 'COACH'),
  user('staff', 'STAFF'),
]

const mockUpdate = jest.fn(async ({ where, data }: any) => ({
  ...users.find((u) => u.id === where.id),
  ...data,
}))

jest.mock('@aah/database', () => ({
  UserRole: {
    STUDENT: 'STUDENT',
    ADMIN: 'ADMIN',
    COACH: 'COACH',
    FACULTY: 'FACULTY',
    STAFF: 'STAFF',
    COMPLIANCE: 'COMPLIANCE',
  },
  prisma: {
    user: {
      findUnique: async ({ where }: any) =>
        users.find((u) => (where.id ? u.id === where.id : u.clerkId === where.clerkId)) ?? null,
      update: (args: any) => mockUpdate(args),
    },
  },
}))

// The bearer token is the user id, optionally followed by ":ROLE" to add a role
// claim. Without it the token has no metadata claim at all.
jest.mock('@clerk/backend', () => ({
  verifyToken: async (token: string) => {
    const [id, role] = token.split(':')
    return role ? { sub: `clerk-${id}`, metadata: { role } } : { sub: `clerk-${id}` }
  },
}))

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  CLERK_SECRET_KEY: 'test-secret',
  JWT_SECRET: 'j'.repeat(32),
  ENCRYPTION_KEY: 'e'.repeat(32),
  LOG_LEVEL: 'error',
  RATE_LIMIT_MAX_REQUESTS: '10000',
})

// The service calls process.loadEnvFile() on import, which throws when there is
// no .env file (as in CI).
Object.assign(process, { loadEnvFile: () => {} })

let app: { fetch: (request: Request) => Response | Promise<Response> }

beforeAll(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  app = (await import('../index')).default as typeof app
})

afterAll(() => jest.restoreAllMocks())
beforeEach(() => mockUpdate.mockClear())

const request = (path: string, token: string, init: RequestInit = {}) =>
  app.fetch(
    new Request(`http://localhost/api/user/${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    })
  )

describe.each(['profile', 'roles'])('GET /api/user/%s/:id', (route) => {
  it('lets a student read their own record without a role claim', async () => {
    expect((await request(`${route}/student-a`, 'student-a')).status).toBe(200)
  })

  it.each([
    ['without a role claim', 'student-a'],
    ['with a role claim', 'student-a:STUDENT_ATHLETE'],
    ['with a stale admin role claim', 'student-a:ADMIN'],
  ])("returns 403 for another user's record %s", async (_label, token) => {
    const response = await request(`${route}/student-b`, token)

    expect(response.status).toBe(403)
    expect(await response.text()).not.toContain('student-b@example.edu')
  })

  it('returns 403 when the caller has no database user', async () => {
    expect((await request(`${route}/student-a`, 'unknown')).status).toBe(403)
  })

  it.each(['admin', 'coach', 'staff'])('lets %s read a student record', async (id) => {
    expect((await request(`${route}/student-a`, id)).status).toBe(200)
  })

  it('returns 404 to staff for a user that does not exist', async () => {
    expect((await request(`${route}/missing`, 'admin')).status).toBe(404)
  })
})

describe('PUT /api/user/profile/:id', () => {
  const rename = (id: string, token: string) =>
    request(`profile/${id}`, token, {
      method: 'PUT',
      body: JSON.stringify({ firstName: 'Changed' }),
    })

  it.each(['student-a', 'coach'])('lets %s update their own profile', async (id) => {
    expect((await rename(id, id)).status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledTimes(1)
  })

  it.each(['student-a', 'coach', 'staff'])("stops %s updating someone else's profile", async (id) => {
    expect((await rename('student-b', id)).status).toBe(403)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('lets an admin update any profile', async () => {
    expect((await rename('student-b', 'admin')).status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledTimes(1)
  })
})
