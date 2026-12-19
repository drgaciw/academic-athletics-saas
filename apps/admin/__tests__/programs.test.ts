const mockAuth = jest.fn()
const mockFindUnique = jest.fn()
const mockUserFindMany = jest.fn()
const mockTutorFindMany = jest.fn()
const mockTutoringFindMany = jest.fn()
const mockTutoringCount = jest.fn()
const mockTutoringUpdate = jest.fn()
const mockTutoringCreate = jest.fn()
const mockStudyHallCreate = jest.fn()
const mockRevalidatePath = jest.fn()
const mockRedirect = jest.fn((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`)
})

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    user: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      findMany: (...args: unknown[]) => mockUserFindMany(...args),
    },
    tutor: {
      findMany: (...args: unknown[]) => mockTutorFindMany(...args),
    },
    tutoringSession: {
      findMany: (...args: unknown[]) => mockTutoringFindMany(...args),
      count: (...args: unknown[]) => mockTutoringCount(...args),
      update: (...args: unknown[]) => mockTutoringUpdate(...args),
      create: (...args: unknown[]) => mockTutoringCreate(...args),
    },
    studyHallAttendance: {
      create: (...args: unknown[]) => mockStudyHallCreate(...args),
    },
  },
}))

jest.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}))

jest.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
}))

jest.mock('@aah/ui', () => ({
  Card: 'Card',
  CardHeader: 'CardHeader',
  CardTitle: 'CardTitle',
  CardDescription: 'CardDescription',
  CardContent: 'CardContent',
  Button: 'Button',
}))

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  cancelTutoringSession,
  createStudyHallSession,
  createTutoringSession,
} from '../app/programs/actions'
import ProgramsPage from '../app/programs/page'

describe('Admin programs page and server actions', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockAuth.mockResolvedValue({ userId: 'clerk_admin_1' })
    mockFindUnique.mockResolvedValue({ role: 'ADMIN' })
    mockTutoringUpdate.mockResolvedValue({ id: 'sess_1', status: 'CANCELLED' })
    mockTutoringCreate.mockResolvedValue({ id: 'sess_new' })
    mockStudyHallCreate.mockResolvedValue({ id: 'sh_new' })
    mockUserFindMany.mockResolvedValue([
      { id: 'stu_1', firstName: 'Taylor', lastName: 'Swift' },
    ])
    mockTutorFindMany.mockResolvedValue([
      { id: 'tut_1', firstName: 'Dr. Alan', lastName: 'Turing' },
    ])
    mockTutoringFindMany.mockResolvedValue([
      {
        id: 'sess_1',
        subject: 'Calculus II',
        scheduledAt: new Date('2026-10-15T15:00:00Z'),
        student: { firstName: 'Taylor', lastName: 'Swift' },
        tutor: { firstName: 'Dr. Alan', lastName: 'Turing' },
      },
    ])
    mockTutoringCount.mockResolvedValue(10)
  })

  it('guards program actions against unauthenticated and unauthorized callers', async () => {
    mockAuth.mockResolvedValue({ userId: null })
    await expect(cancelTutoringSession('sess_1')).rejects.toThrow('Unauthorized')
    await expect(createTutoringSession({} as never)).rejects.toThrow('Unauthorized')
    await expect(createStudyHallSession({} as never)).rejects.toThrow('Unauthorized')

    mockAuth.mockResolvedValue({ userId: 'u_student' })
    mockFindUnique.mockResolvedValue({ role: 'STUDENT' })
    await expect(cancelTutoringSession('sess_1')).rejects.toThrow('Forbidden')
    await expect(createTutoringSession({} as never)).rejects.toThrow('Forbidden')
    await expect(createStudyHallSession({} as never)).rejects.toThrow('Forbidden')

    expect(mockTutoringUpdate).not.toHaveBeenCalled()
    expect(mockTutoringCreate).not.toHaveBeenCalled()
    expect(mockStudyHallCreate).not.toHaveBeenCalled()
  })

  it('cancels a tutoring session and revalidates paths', async () => {
    const bad = await cancelTutoringSession('   ')
    expect(bad.success).toBe(false)
    expect(mockTutoringUpdate).not.toHaveBeenCalled()

    const res = await cancelTutoringSession('sess_1')
    expect(res).toEqual({ success: true })
    expect(mockTutoringUpdate).toHaveBeenCalledWith({
      where: { id: 'sess_1' },
      data: { status: 'CANCELLED' },
    })
    expect(mockRevalidatePath).toHaveBeenCalledWith('/programs')
  })

  it('validates and creates a tutoring session', async () => {
    const bad = await createTutoringSession({
      studentId: '',
      tutorId: 'tut_1',
      subject: 'Math',
      scheduledAt: 'not-a-date',
      duration: 5,
    })
    expect(bad.success).toBe(false)
    expect(mockTutoringCreate).not.toHaveBeenCalled()

    const ok = await createTutoringSession({
      studentId: 'stu_1',
      tutorId: 'tut_1',
      subject: 'Physics',
      scheduledAt: '2026-10-20T14:00:00Z',
      duration: 60,
      location: 'Room 204',
      meetingType: 'IN_PERSON',
    })
    expect(ok).toEqual({ success: true, id: 'sess_new' })
    expect(mockTutoringCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          studentId: 'stu_1',
          tutorId: 'tut_1',
          subject: 'Physics',
          duration: 60,
          status: 'SCHEDULED',
        }),
      })
    )
    expect(mockRevalidatePath).toHaveBeenCalledWith('/programs')
  })

  it('validates and creates a study hall session', async () => {
    const bad = await createStudyHallSession({
      studentId: 'stu_1',
      checkInTime: 'bad-date',
      location: '',
    })
    expect(bad.success).toBe(false)
    expect(mockStudyHallCreate).not.toHaveBeenCalled()

    const ok = await createStudyHallSession({
      studentId: 'stu_1',
      checkInTime: '2026-10-20T18:00:00Z',
      duration: 90,
      location: 'Athletic Study Center',
      activity: 'STUDYING',
    })
    expect(ok).toEqual({ success: true, id: 'sh_new' })
    expect(mockStudyHallCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          studentId: 'stu_1',
          location: 'Athletic Study Center',
          duration: 90,
          activity: 'STUDYING',
        }),
      })
    )
    expect(mockRevalidatePath).toHaveBeenCalledWith('/programs')
  })

  it('renders tutor full name on upcoming session rows and has zero dead buttons', async () => {
    const tree = await ProgramsPage()
    const serialized = JSON.stringify(tree)

    expect(serialized).toContain('Dr. Alan')
    expect(serialized).toContain('Turing')
    expect(serialized).toContain('Taylor')
    expect(serialized).toContain('Swift')

    const pageSrc = readFileSync(resolve(__dirname, '../app/programs/page.tsx'), 'utf8')
    // No unwired raw <Button> elements left in the server component
    expect(pageSrc).not.toMatch(/<Button\b[^>]*>/)
  })
})
