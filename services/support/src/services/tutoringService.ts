import { prisma } from '@aah/database'
import {
  ITutoringService,
  TutoringSession,
  TutorAvailability,
  TimeSlot,
  BookTutoringInput,
  TutoringAvailabilityInput,
} from '../types'
import { AppError } from '../middleware/errorHandler'
import { availabilityEngine } from './availabilityEngine'
import { resolveStudentProfile, resolveStudentUserId } from './studentResolver'

type PrismaSessionWithTutor = {
  id: string
  studentId: string
  tutorId: string
  subject: string
  scheduledAt: Date
  duration: number
  status: string
  notes: string | null
  createdAt: Date
  updatedAt: Date
  tutor?: { firstName: string; lastName: string } | null
}

function mapTutoringSession(row: PrismaSessionWithTutor): TutoringSession {
  const startTime = new Date(row.scheduledAt)
  const endTime = new Date(startTime.getTime() + row.duration * 60_000)
  return {
    id: row.id,
    studentId: row.studentId,
    tutorId: row.tutorId,
    tutorName: row.tutor
      ? `${row.tutor.firstName} ${row.tutor.lastName}`.trim()
      : undefined,
    subject: row.subject,
    startTime,
    endTime,
    status: row.status as TutoringSession['status'],
    notes: row.notes ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function timesOverlap(start1: Date, end1: Date, start2: Date, end2: Date): boolean {
  return start1 < end2 && start2 < end1
}

export class TutoringService implements ITutoringService {
  async bookSession(data: BookTutoringInput): Promise<TutoringSession> {
    try {
      const startTime = new Date(data.startTime)
      const endTime = new Date(data.endTime)

      if (startTime >= endTime) {
        throw new AppError(
          400,
          'INVALID_TIME_RANGE',
          'End time must be after start time'
        )
      }

      const duration = Math.round((endTime.getTime() - startTime.getTime()) / 60_000)
      if (duration <= 0) {
        throw new AppError(
          400,
          'INVALID_TIME_RANGE',
          'Session duration must be at least 1 minute'
        )
      }

      const student = await resolveStudentProfile(data.studentId)
      if (!student) {
        throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student not found')
      }

      const tutor = await prisma.tutor.findUnique({
        where: { id: data.tutorId },
      })

      if (!tutor || !tutor.isActive) {
        throw new AppError(404, 'TUTOR_NOT_FOUND', 'Tutor not found or inactive')
      }

      const hasConflict = await availabilityEngine.checkConflicts(
        student.id,
        startTime,
        endTime
      )

      if (hasConflict) {
        throw new AppError(
          409,
          'SCHEDULING_CONFLICT',
          'Student has a scheduling conflict at this time'
        )
      }

      const tutorConflict = await availabilityEngine.checkConflicts(
        tutor.id,
        startTime,
        endTime
      )

      if (tutorConflict) {
        throw new AppError(
          409,
          'TUTOR_UNAVAILABLE',
          'Tutor is not available at this time'
        )
      }

      const created = await prisma.tutoringSession.create({
        data: {
          studentId: student.userId,
          tutorId: tutor.id,
          userId: tutor.userId ?? undefined,
          subject: data.subject,
          scheduledAt: startTime,
          duration,
          status: 'SCHEDULED',
          notes: data.notes,
        },
        include: {
          tutor: {
            select: { firstName: true, lastName: true },
          },
        },
      })

      return mapTutoringSession(created)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error booking tutoring session:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to book tutoring session')
    }
  }

  async getTutorAvailability(
    params: TutoringAvailabilityInput
  ): Promise<TutorAvailability[]> {
    try {
      const startDate = new Date(params.startDate)
      const endDate = new Date(params.endDate)

      if (startDate >= endDate) {
        throw new AppError(
          400,
          'INVALID_TIME_RANGE',
          'endDate must be after startDate'
        )
      }

      const tutors = await prisma.tutor.findMany({
        where: {
          isActive: true,
          ...(params.tutorId ? { id: params.tutorId } : {}),
        },
        orderBy: { lastName: 'asc' },
      })

      const filteredTutors = params.subject
        ? tutors.filter((t) =>
            t.subjects.some((s) =>
              s.toLowerCase().includes(params.subject!.toLowerCase())
            )
          )
        : tutors

      if (filteredTutors.length === 0) {
        return []
      }

      const existingSessions = await prisma.tutoringSession.findMany({
        where: {
          tutorId: { in: filteredTutors.map((t) => t.id) },
          status: 'SCHEDULED',
          scheduledAt: { lt: endDate },
        },
        select: {
          tutorId: true,
          scheduledAt: true,
          duration: true,
        },
      })

      return filteredTutors.map((tutor) => {
        const tutorSessions = existingSessions.filter((s) => s.tutorId === tutor.id)
        const slots = this.buildTutorSlots(startDate, endDate, tutorSessions)

        return {
          tutorId: tutor.id,
          tutorName: `${tutor.firstName} ${tutor.lastName}`.trim(),
          subject: params.subject || tutor.subjects[0] || 'General Tutoring',
          availableSlots: slots,
          totalSessions: tutor.totalSessions,
          averageRating: tutor.rating ?? undefined,
        }
      })
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error getting tutor availability:', error)
      throw new AppError(
        500,
        'DATABASE_ERROR',
        'Failed to retrieve tutor availability'
      )
    }
  }

  async cancelSession(sessionId: string, studentId: string): Promise<TutoringSession> {
    try {
      const resolvedUserId = await resolveStudentUserId(studentId)

      const existing = await prisma.tutoringSession.findUnique({
        where: { id: sessionId },
        include: {
          tutor: { select: { firstName: true, lastName: true } },
        },
      })

      if (!existing) {
        throw new AppError(404, 'SESSION_NOT_FOUND', 'Tutoring session not found')
      }

      if (existing.studentId !== resolvedUserId) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'You can only cancel your own tutoring sessions'
        )
      }

      if (existing.status === 'CANCELLED') {
        throw new AppError(
          409,
          'ALREADY_CANCELLED',
          'Tutoring session is already cancelled'
        )
      }

      const updated = await prisma.tutoringSession.update({
        where: { id: sessionId },
        data: { status: 'CANCELLED' },
        include: {
          tutor: { select: { firstName: true, lastName: true } },
        },
      })

      return mapTutoringSession(updated)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error cancelling tutoring session:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to cancel tutoring session')
    }
  }

  async getStudentSessions(studentId: string): Promise<TutoringSession[]> {
    try {
      const resolvedUserId = await resolveStudentUserId(studentId)

      const rows = await prisma.tutoringSession.findMany({
        where: { studentId: resolvedUserId },
        include: {
          tutor: { select: { firstName: true, lastName: true } },
        },
        orderBy: { scheduledAt: 'asc' },
      })

      return rows.map(mapTutoringSession)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error getting student sessions:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to retrieve student sessions')
    }
  }

  private buildTutorSlots(
    startDate: Date,
    endDate: Date,
    bookedSessions: Array<{ scheduledAt: Date; duration: number }>
  ): TimeSlot[] {
    const slots: TimeSlot[] = []
    const maxEnd = new Date(
      Math.min(endDate.getTime(), startDate.getTime() + 14 * 24 * 60 * 60_000)
    )
    const currentDate = new Date(startDate)

    while (currentDate <= maxEnd) {
      const dayOfWeek = currentDate.getUTCDay()
      if (dayOfWeek !== 0 && dayOfWeek !== 6) {
        for (let hour = 9; hour < 17; hour++) {
          const slotStart = new Date(currentDate)
          slotStart.setUTCHours(hour, 0, 0, 0)
          const slotEnd = new Date(slotStart.getTime() + 60 * 60_000)

          if (slotStart < startDate || slotEnd > endDate) {
            continue
          }

          const hasOverlap = bookedSessions.some((session) => {
            const sStart = new Date(session.scheduledAt)
            const sEnd = new Date(sStart.getTime() + session.duration * 60_000)
            return timesOverlap(slotStart, slotEnd, sStart, sEnd)
          })

          slots.push({
            startTime: slotStart,
            endTime: slotEnd,
            isAvailable: !hasOverlap,
          })
        }
      }

      currentDate.setUTCDate(currentDate.getUTCDate() + 1)
    }

    return slots
  }
}

export const tutoringService = new TutoringService()
