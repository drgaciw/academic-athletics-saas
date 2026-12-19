'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@aah/database'
import { requireAdminActionAccess } from '../../lib/admin-auth'

const cancelSessionSchema = z.object({
  sessionId: z.string().trim().min(1, 'Session ID is required'),
})

const createTutoringSessionSchema = z.object({
  studentId: z.string().trim().min(1, 'Student is required'),
  tutorId: z.string().trim().min(1, 'Tutor is required'),
  subject: z.string().trim().min(2, 'Subject is required').max(120),
  scheduledAt: z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Valid scheduled date is required'),
  duration: z.coerce.number().int().min(15).max(240),
  location: z.string().trim().max(200).optional(),
  meetingType: z.enum(['IN_PERSON', 'VIRTUAL']).default('IN_PERSON'),
})

const createStudyHallSessionSchema = z.object({
  studentId: z.string().trim().min(1, 'Student is required'),
  checkInTime: z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Valid check-in time is required'),
  duration: z.coerce.number().int().min(15).max(480).optional(),
  location: z.string().trim().min(2, 'Location is required').max(200),
  activity: z.string().trim().max(120).optional(),
})

export type CreateTutoringSessionInput = {
  studentId: string
  tutorId: string
  subject: string
  scheduledAt: string
  duration: number
  location?: string
  meetingType?: 'IN_PERSON' | 'VIRTUAL'
}

export type CreateStudyHallSessionInput = {
  studentId: string
  checkInTime: string
  duration?: number
  location: string
  activity?: string
}

export async function cancelTutoringSession(
  sessionId: string
): Promise<{ success: boolean; error?: string }> {
  await requireAdminActionAccess()

  const parsed = cancelSessionSchema.safeParse({ sessionId })
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid session ID',
    }
  }

  try {
    await prisma.tutoringSession.update({
      where: { id: parsed.data.sessionId },
      data: { status: 'CANCELLED' },
    })
    revalidatePath('/programs')
    return { success: true }
  } catch (error) {
    console.error('Error cancelling tutoring session:', error)
    return { success: false, error: 'Failed to cancel tutoring session' }
  }
}

export async function createTutoringSession(
  input: CreateTutoringSessionInput
): Promise<{ success: boolean; id?: string; error?: string }> {
  await requireAdminActionAccess()

  const parsed = createTutoringSessionSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid tutoring session details',
    }
  }

  try {
    const created = await prisma.tutoringSession.create({
      data: {
        studentId: parsed.data.studentId,
        tutorId: parsed.data.tutorId,
        subject: parsed.data.subject,
        scheduledAt: new Date(parsed.data.scheduledAt),
        duration: parsed.data.duration,
        location: parsed.data.location || null,
        meetingType: parsed.data.meetingType,
        status: 'SCHEDULED',
      },
    })
    revalidatePath('/programs')
    return { success: true, id: created.id }
  } catch (error) {
    console.error('Error creating tutoring session:', error)
    return { success: false, error: 'Failed to create tutoring session' }
  }
}

export async function createStudyHallSession(
  input: CreateStudyHallSessionInput
): Promise<{ success: boolean; id?: string; error?: string }> {
  await requireAdminActionAccess()

  const parsed = createStudyHallSessionSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid study hall details',
    }
  }

  try {
    const created = await prisma.studyHallAttendance.create({
      data: {
        studentId: parsed.data.studentId,
        checkInTime: new Date(parsed.data.checkInTime),
        duration: parsed.data.duration ?? null,
        location: parsed.data.location,
        activity: parsed.data.activity || null,
      },
    })
    revalidatePath('/programs')
    return { success: true, id: created.id }
  } catch (error) {
    console.error('Error creating study hall session:', error)
    return { success: false, error: 'Failed to create study hall session' }
  }
}
