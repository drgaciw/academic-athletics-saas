const mockAuth = jest.fn()
const mockUserDelete = jest.fn()
const mockFindUnique = jest.fn()
const mockUserCreate = jest.fn()
const mockUserUpdate = jest.fn()
const mockRevalidatePath = jest.fn()
const mockRedirect = jest.fn((_url?: string): never => {
  const error = new Error('NEXT_REDIRECT')
  ;(error as Error & { digest?: string }).digest = 'NEXT_REDIRECT;replace;/students;303'
  throw error
})

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    user: {
      delete: (...args: unknown[]) => mockUserDelete(...args),
      findMany: jest.fn(),
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      create: (...args: unknown[]) => mockUserCreate(...args),
      update: (...args: unknown[]) => mockUserUpdate(...args),
    },
    studentProfile: {
      updateMany: jest.fn(),
    },
  },
  Prisma: {},
}))

jest.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}))

jest.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
}))

import {
  createStudent,
  deleteStudent,
  getStudent,
  updateStudent,
} from '../app/students/actions'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('admin student actions', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockAuth.mockResolvedValue({ userId: 'clerk_admin_1' })
    mockFindUnique.mockResolvedValue({ role: 'ADMIN' })
    mockUserDelete.mockResolvedValue({ id: 'student_1' })
    mockUserCreate.mockResolvedValue({ id: 'student_new' })
    mockUserUpdate.mockResolvedValue({ id: 'student_1' })
  })

  it('propagates redirect after a successful delete instead of returning failure', async () => {
    await expect(deleteStudent('student_1')).rejects.toThrow('NEXT_REDIRECT')

    expect(mockUserDelete).toHaveBeenCalledWith({ where: { id: 'student_1', role: 'STUDENT' } })
    expect(mockRevalidatePath).toHaveBeenCalledWith('/students')
    expect(mockRedirect).toHaveBeenCalledWith('/students')
  })

  it('returns failure when delete throws a real database error', async () => {
    mockUserDelete.mockRejectedValue(new Error('db down'))

    await expect(deleteStudent('student_1')).resolves.toEqual({
      success: false,
      error: 'Failed to delete student',
    })
    expect(mockRedirect).not.toHaveBeenCalled()
  })

  it('passes the updateStudent server action directly into StudentForm', () => {
    const source = readFileSync(
      join(__dirname, '../app/students/[id]/edit/page.tsx'),
      'utf8'
    )

    expect(source).toContain('onUpdate={updateStudent}')
    expect(source).not.toMatch(/const handleUpdate\s*=/)
  })

  it('validates createStudent inputs with Zod and rejects invalid values before hitting DB', async () => {
    const badEmail = await createStudent({
      email: 'not-an-email',
      firstName: 'Jane',
      lastName: 'Doe',
      studentId: 'STU-100',
      sport: 'Soccer',
    })
    expect(badEmail.success).toBe(false)
    expect(mockUserCreate).not.toHaveBeenCalled()

    const badGpa = await createStudent({
      email: 'jane@uni.edu',
      firstName: 'Jane',
      lastName: 'Doe',
      studentId: 'STU-100',
      sport: 'Soccer',
      gpa: 4.5,
    })
    expect(badGpa.success).toBe(false)
    expect(mockUserCreate).not.toHaveBeenCalled()

    const badCredits = await createStudent({
      email: 'jane@uni.edu',
      firstName: 'Jane',
      lastName: 'Doe',
      studentId: 'STU-100',
      sport: 'Soccer',
      creditHours: 12.5,
    })
    expect(badCredits.success).toBe(false)
    expect(mockUserCreate).not.toHaveBeenCalled()

    const badStatus = await createStudent({
      email: 'jane@uni.edu',
      firstName: 'Jane',
      lastName: 'Doe',
      studentId: 'STU-100',
      sport: 'Soccer',
      eligibilityStatus: 'INVALID_STATUS',
    })
    expect(badStatus.success).toBe(false)
    expect(mockUserCreate).not.toHaveBeenCalled()
  })

  it('creates student with UUID clerkId and maps P2002 unique violations cleanly', async () => {
    const res = await createStudent({
      email: 'jane@uni.edu',
      firstName: 'Jane',
      lastName: 'Doe',
      studentId: 'STU-100',
      sport: 'Soccer',
      gpa: 3.5,
      creditHours: 15,
    })
    expect(res).toEqual({ success: true, id: 'student_new' })

    const createArg = mockUserCreate.mock.calls[0][0] as { data: { clerkId: string } }
    expect(createArg.data.clerkId).toMatch(
      /^temp_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    )

    mockUserCreate.mockRejectedValueOnce({ code: 'P2002', meta: { target: ['email'] } })
    const dupEmail = await createStudent({
      email: 'jane@uni.edu',
      firstName: 'Jane',
      lastName: 'Doe',
      studentId: 'STU-101',
      sport: 'Soccer',
    })
    expect(dupEmail.success).toBe(false)
    expect(dupEmail.error).toMatch(/email/i)

    mockUserCreate.mockRejectedValueOnce({ code: 'P2002', meta: { target: ['studentId'] } })
    const dupStudentId = await createStudent({
      email: 'jane2@uni.edu',
      firstName: 'Jane',
      lastName: 'Doe',
      studentId: 'STU-100',
      sport: 'Soccer',
    })
    expect(dupStudentId.success).toBe(false)
    expect(dupStudentId.error).toMatch(/student id/i)
  })

  it('validates updateStudent, uses studentProfile upsert, and maps P2002', async () => {
    const badUpdate = await updateStudent('student_1', { gpa: -1 })
    expect(badUpdate.success).toBe(false)
    expect(mockUserUpdate).not.toHaveBeenCalled()

    const okUpdate = await updateStudent('student_1', {
      gpa: 3.8,
      creditHours: 12,
      sport: 'Track',
      studentId: 'STU-200',
    })
    expect(okUpdate).toEqual({ success: true })

    const updateArg = mockUserUpdate.mock.calls[0][0] as {
      data: { studentProfile?: { upsert?: unknown; update?: unknown } }
    }
    expect(updateArg.data.studentProfile?.upsert).toBeDefined()
    expect(updateArg.data.studentProfile?.update).toBeUndefined()

    mockUserUpdate.mockRejectedValueOnce({ code: 'P2002', meta: { target: ['email'] } })
    const dupUpdate = await updateStudent('student_1', { email: 'taken@uni.edu' })
    expect(dupUpdate.success).toBe(false)
    expect(dupUpdate.error).toMatch(/email/i)
  })

  it('returns null from getStudent when not found or non-student', async () => {
    mockFindUnique
      .mockResolvedValueOnce({ role: 'ADMIN' })
      .mockResolvedValueOnce(null)

    await expect(getStudent('missing')).resolves.toBeNull()
  })
})
