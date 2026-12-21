jest.mock('@clerk/backend', () => ({
  verifyToken: jest.fn(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    studentProfile: { findFirst: jest.fn(), findUnique: jest.fn() },
    tutor: { findMany: jest.fn(), findUnique: jest.fn() },
    tutoringSession: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    studyHallAttendance: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
    workshop: { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    workshopRegistration: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
    mentorMatch: { findMany: jest.fn() },
    calendarEvent: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    $transaction: jest.fn(),
  },
}))

const baseEnv = {
  DATABASE_URL: 'postgresql://localhost:5432/aah',
  CLERK_SECRET_KEY: 'sk_test_placeholder',
  JWT_SECRET: 'a'.repeat(32),
  ENCRYPTION_KEY: 'b'.repeat(32),
  ALLOWED_ORIGINS: 'https://support.example.com',
  CORS_CREDENTIALS: 'true',
  NODE_ENV: 'test',
}

describe('Support route Zod input validation', () => {
  const savedEnv = { ...process.env }

  beforeEach(() => {
    jest.clearAllMocks()
    Object.assign(process.env, baseEnv)
  })

  afterAll(() => {
    process.env = savedEnv
  })

  async function loadAuthedApp() {
    jest.resetModules()
    const clerk = await import('@clerk/backend')
    ;(clerk.verifyToken as jest.Mock).mockResolvedValue({
      sub: 'clerk_stu_1',
      email: 'stu@example.com',
      metadata: { userId: 'user-1', role: 'STUDENT_ATHLETE' },
    })
    const db = await import('@aah/database')
    ;(db.prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: 'user-1',
      studentProfile: { id: 'profile-1' },
    })
    const mod = await import('../index')
    return mod.default
  }

  it('returns 400 on invalid tutoring availability dates', async () => {
    const server = await loadAuthedApp()
    const res = await server.fetch(
      new Request('http://localhost/api/support/tutoring/availability?startDate=not-a-date&endDate=also-bad', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )
    expect(res.status).toBe(400)
  })

  it('returns 400 on malformed JSON or missing fields for checkout, tutoring cancel, workshop cancel, and mentoring cancel', async () => {
    const server = await loadAuthedApp()
    const headers = {
      Authorization: 'Bearer valid-token',
      'Content-Type': 'application/json',
    }

    const checkoutBad = await server.fetch(
      new Request('http://localhost/api/support/study-hall/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({ studentId: '' }),
      })
    )
    expect(checkoutBad.status).toBe(400)

    const tutoringCancelMalformed = await server.fetch(
      new Request('http://localhost/api/support/tutoring/sess-1', {
        method: 'DELETE',
        headers,
        body: '{invalid-json',
      })
    )
    expect(tutoringCancelMalformed.status).toBe(400)

    const workshopCancelBad = await server.fetch(
      new Request('http://localhost/api/support/workshop/reg-1', {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ studentId: '' }),
      })
    )
    expect(workshopCancelBad.status).toBe(400)

    const mentoringCancelBad = await server.fetch(
      new Request('http://localhost/api/support/mentoring/session/evt-1', {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ userId: '' }),
      })
    )
    expect(mentoringCancelBad.status).toBe(400)

    const studyHallInvalidLimit = await server.fetch(
      new Request('http://localhost/api/support/study-hall/attendance/profile-1?limit=abc', {
        headers: { Authorization: 'Bearer valid-token' },
      })
    )
    expect(studyHallInvalidLimit.status).toBe(400)
  })
})
