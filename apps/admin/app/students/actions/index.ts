'use server'

import { randomUUID } from 'node:crypto'
import { auth as clerkAuth } from '@clerk/nextjs/server'
import { prisma, Prisma } from '@aah/database'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireAdminActionAccess } from '../../../lib/admin-auth'

const ELIGIBILITY_STATUSES = ['PENDING', 'ELIGIBLE', 'INELIGIBLE', 'CONDITIONAL'] as const
const ENROLLMENT_STATUSES = ['FULL_TIME', 'PART_TIME', 'WITHDRAWN'] as const

const createStudentSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  firstName: z.string().trim().min(1, 'First name is required'),
  lastName: z.string().trim().min(1, 'Last name is required'),
  studentId: z.string().trim().min(1, 'Student ID is required'),
  sport: z.string().trim().min(1, 'Sport is required'),
  team: z.string().trim().optional(),
  gpa: z
    .number()
    .min(0, 'GPA must be between 0 and 4')
    .max(4, 'GPA must be between 0 and 4')
    .optional(),
  creditHours: z
    .number()
    .int('Credit hours must be a whole number')
    .min(0, 'Credit hours must be 0 or greater')
    .optional(),
  eligibilityStatus: z.enum(ELIGIBILITY_STATUSES).optional(),
  academicStanding: z.string().trim().optional(),
  enrollmentStatus: z.enum(ENROLLMENT_STATUSES).optional(),
  major: z.string().trim().optional(),
  minor: z.string().trim().optional(),
  advisor: z.string().trim().optional(),
  expectedGradDate: z
    .string()
    .refine((value) => !value || !Number.isNaN(Date.parse(value)), 'Invalid graduation date')
    .optional(),
})

const updateStudentSchema = createStudentSchema.partial()

export type StudentFormData = {
  email: string
  firstName: string
  lastName: string
  studentId: string
  sport: string
  team?: string
  gpa?: number
  creditHours?: number
  eligibilityStatus?: string
  academicStanding?: string
  enrollmentStatus?: string
  major?: string
  minor?: string
  advisor?: string
  expectedGradDate?: string
}

function getUniqueConstraintErrorMessage(error: unknown): string | null {
  if (!error || typeof error !== 'object') {
    return null
  }
  const prismaError = error as { code?: unknown; meta?: { target?: unknown } }
  if (prismaError.code !== 'P2002') {
    return null
  }

  const target = prismaError.meta?.target
  const targetList = Array.isArray(target)
    ? target.map(String)
    : typeof target === 'string'
      ? [target]
      : []

  if (targetList.some((field) => field.toLowerCase().includes('email'))) {
    return 'A student with this email address already exists'
  }
  if (targetList.some((field) => field.toLowerCase().includes('studentid'))) {
    return 'A student with this Student ID already exists'
  }
  return 'A student with this email or Student ID already exists'
}

export async function getStudents(filters?: {
  sport?: string
  eligibilityStatus?: string
  search?: string
}) {
  await requireAdminActionAccess()
  const { userId } = await clerkAuth()

  if (!userId) {
    throw new Error('Unauthorized')
  }

  const where: Prisma.UserWhereInput = {
    role: 'STUDENT',
  }

  if (filters?.search) {
    where.OR = [
      { firstName: { contains: filters.search, mode: 'insensitive' } },
      { lastName: { contains: filters.search, mode: 'insensitive' } },
      { email: { contains: filters.search, mode: 'insensitive' } },
      {
        studentProfile: {
          studentId: { contains: filters.search, mode: 'insensitive' },
        },
      },
    ]
  }

  const profileWhere: Prisma.StudentProfileWhereInput = {}
  if (filters?.sport) {
    profileWhere.sport = filters.sport
  }
  if (filters?.eligibilityStatus) {
    profileWhere.eligibilityStatus = filters.eligibilityStatus
  }
  if (Object.keys(profileWhere).length > 0) {
    where.studentProfile = { is: profileWhere }
  }

  const students = await prisma.user.findMany({
    where,
    include: {
      studentProfile: {
        include: {
          complianceRecords: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      },
    },
    orderBy: { lastName: 'asc' },
  })

  return students
}

export async function getStudent(id: string) {
  await requireAdminActionAccess()
  const { userId } = await clerkAuth()

  if (!userId) {
    throw new Error('Unauthorized')
  }

  const student = await prisma.user.findUnique({
    where: { id },
    include: {
      studentProfile: {
        include: {
          complianceRecords: {
            orderBy: { createdAt: 'desc' },
            take: 5,
          },
          alerts: {
            orderBy: { createdAt: 'desc' },
            take: 5,
          },
          performanceMetrics: {
            orderBy: { recordedAt: 'desc' },
            take: 10,
          },
        },
      },
    },
  })

  if (!student || student.role !== 'STUDENT') {
    return null
  }

  return student
}

export async function createStudent(data: StudentFormData) {
  await requireAdminActionAccess()
  const { userId } = await clerkAuth()

  if (!userId) {
    throw new Error('Unauthorized')
  }

  const parsed = createStudentSchema.safeParse(data)
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || 'Invalid student data',
    }
  }

  const valid = parsed.data

  try {
    const user = await prisma.user.create({
      data: {
        email: valid.email,
        firstName: valid.firstName,
        lastName: valid.lastName,
        role: 'STUDENT',
        clerkId: `temp_${randomUUID()}`, // Temporary - should be set by Clerk webhook
        studentProfile: {
          create: {
            studentId: valid.studentId,
            sport: valid.sport,
            team: valid.team || undefined,
            gpa: valid.gpa,
            creditHours: valid.creditHours ?? 0,
            eligibilityStatus: valid.eligibilityStatus ?? 'PENDING',
            academicStanding: valid.academicStanding || undefined,
            enrollmentStatus: valid.enrollmentStatus ?? 'FULL_TIME',
            major: valid.major || undefined,
            minor: valid.minor || undefined,
            advisor: valid.advisor || undefined,
            expectedGradDate: valid.expectedGradDate ? new Date(valid.expectedGradDate) : null,
          },
        },
      },
    })

    revalidatePath('/students')
    return { success: true, id: user.id }
  } catch (error) {
    const duplicateMessage = getUniqueConstraintErrorMessage(error)
    if (duplicateMessage) {
      return { success: false, error: duplicateMessage }
    }
    console.error('Error creating student:', error)
    return { success: false, error: 'Failed to create student' }
  }
}

export async function updateStudent(id: string, data: Partial<StudentFormData>) {
  await requireAdminActionAccess()
  const { userId } = await clerkAuth()

  if (!userId) {
    throw new Error('Unauthorized')
  }

  const parsed = updateStudentSchema.safeParse(data)
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || 'Invalid student data',
    }
  }

  const valid = parsed.data

  try {
    const profileFields = {
      ...(valid.studentId !== undefined && { studentId: valid.studentId }),
      ...(valid.sport !== undefined && { sport: valid.sport }),
      ...(valid.team !== undefined && { team: valid.team }),
      ...(valid.gpa !== undefined && { gpa: valid.gpa }),
      ...(valid.creditHours !== undefined && { creditHours: valid.creditHours }),
      ...(valid.eligibilityStatus !== undefined && { eligibilityStatus: valid.eligibilityStatus }),
      ...(valid.academicStanding !== undefined && { academicStanding: valid.academicStanding }),
      ...(valid.enrollmentStatus !== undefined && { enrollmentStatus: valid.enrollmentStatus }),
      ...(valid.major !== undefined && { major: valid.major }),
      ...(valid.minor !== undefined && { minor: valid.minor }),
      ...(valid.advisor !== undefined && { advisor: valid.advisor }),
      ...(valid.expectedGradDate !== undefined && {
        expectedGradDate: valid.expectedGradDate ? new Date(valid.expectedGradDate) : null,
      }),
    }
    const hasProfileUpdate = Object.keys(profileFields).length > 0

    await prisma.user.update({
      where: { id, role: 'STUDENT' },
      data: {
        ...(valid.email !== undefined && { email: valid.email }),
        ...(valid.firstName !== undefined && { firstName: valid.firstName }),
        ...(valid.lastName !== undefined && { lastName: valid.lastName }),
        ...(hasProfileUpdate && {
          studentProfile: {
            upsert: {
              update: profileFields,
              create: {
                studentId: valid.studentId ?? `STU-${randomUUID().slice(0, 8)}`,
                sport: valid.sport ?? 'Unspecified',
                ...profileFields,
              },
            },
          },
        }),
      },
    })

    revalidatePath('/students')
    revalidatePath(`/students/${id}`)
    return { success: true }
  } catch (error) {
    const duplicateMessage = getUniqueConstraintErrorMessage(error)
    if (duplicateMessage) {
      return { success: false, error: duplicateMessage }
    }
    console.error('Error updating student:', error)
    return { success: false, error: 'Failed to update student' }
  }
}

export async function deleteStudent(id: string) {
  await requireAdminActionAccess()
  const { userId } = await clerkAuth()

  if (!userId) {
    throw new Error('Unauthorized')
  }

  try {
    await prisma.user.delete({
      where: { id, role: 'STUDENT' },
    })
  } catch (error) {
    console.error('Error deleting student:', error)
    return { success: false, error: 'Failed to delete student' }
  }

  // redirect() throws a special control-flow error; keep it outside try/catch
  // so a successful delete is not swallowed as a false failure response.
  revalidatePath('/students')
  redirect('/students')
}

export async function bulkUpdateEligibility(studentIds: string[], eligibilityStatus: string) {
  await requireAdminActionAccess()
  const { userId } = await clerkAuth()

  if (!userId) {
    throw new Error('Unauthorized')
  }

  const statusResult = z.enum(ELIGIBILITY_STATUSES).safeParse(eligibilityStatus)
  if (!statusResult.success) {
    return { success: false, error: 'Invalid eligibility status' }
  }

  try {
    await prisma.studentProfile.updateMany({
      where: {
        userId: { in: studentIds },
      },
      data: {
        eligibilityStatus: statusResult.data,
      },
    })

    revalidatePath('/students')
    return { success: true, count: studentIds.length }
  } catch (error) {
    console.error('Error bulk updating students:', error)
    return { success: false, error: 'Failed to update students' }
  }
}

export async function exportStudents(format: 'csv' | 'json') {
  await requireAdminActionAccess()
  const { userId } = await clerkAuth()

  if (!userId) {
    throw new Error('Unauthorized')
  }

  const students = await getStudents()

  if (format === 'json') {
    return JSON.stringify(students, null, 2)
  }

  const headers = [
    'Name',
    'Email',
    'Student ID',
    'Sport',
    'GPA',
    'Credits',
    'Eligibility',
    'Academic Standing',
  ]

  const rows = students.map((s) => [
    `${s.firstName} ${s.lastName}`,
    s.email,
    s.studentProfile?.studentId || '',
    s.studentProfile?.sport || '',
    s.studentProfile?.gpa != null ? s.studentProfile.gpa.toFixed(2) : '',
    s.studentProfile?.creditHours ?? 0,
    s.studentProfile?.eligibilityStatus || '',
    s.studentProfile?.academicStanding || '',
  ])

  const escapeCsvCell = (value: unknown): string => {
    const raw = String(value ?? '')
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
    return `"${neutralized.replace(/"/g, '""')}"`
  }

  const csv = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\n')

  return csv
}
