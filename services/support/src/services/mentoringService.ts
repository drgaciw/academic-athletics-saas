import { prisma } from '@aah/database'
import {
  IMentoringService,
  MentorMatch,
  MentoringSession,
  ScheduleMentoringSessionInput,
} from '../types'
import { AppError } from '../middleware/errorHandler'
import { availabilityEngine } from './availabilityEngine'
import { resolveStudentProfile } from './studentResolver'

type CalendarEventRow = {
  id: string
  userId: string
  title: string
  description: string | null
  eventType: string
  startTime: Date
  endTime: Date
  metadata: unknown
  createdAt: Date
  updatedAt: Date
}

function mapCalendarEventToSession(event: CalendarEventRow): MentoringSession {
  const meta = (event.metadata ?? {}) as Record<string, unknown>
  const duration = Math.max(
    1,
    Math.round((new Date(event.endTime).getTime() - new Date(event.startTime).getTime()) / 60_000)
  )

  return {
    id: event.id,
    mentorId: typeof meta.mentorId === 'string' ? meta.mentorId : '',
    menteeId: typeof meta.menteeId === 'string' ? meta.menteeId : event.userId,
    scheduledAt: event.startTime,
    duration,
    status: (typeof meta.status === 'string'
      ? meta.status
      : 'SCHEDULED') as MentoringSession['status'],
    topic:
      typeof meta.topic === 'string'
        ? meta.topic
        : event.title.replace(/^Mentoring:\s*/i, ''),
    notes:
      typeof meta.notes === 'string'
        ? meta.notes
        : event.description ?? undefined,
    feedback: typeof meta.feedback === 'string' ? meta.feedback : undefined,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
  }
}

function formatUserName(user: { firstName: string | null; lastName: string | null; email: string }): string {
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim()
  return fullName || user.email
}

export class MentoringService implements IMentoringService {
  async getMentorMatches(studentId: string): Promise<MentorMatch[]> {
    try {
      const student = await prisma.studentProfile.findFirst({
        where: {
          OR: [{ id: studentId }, { studentId }, { userId: studentId }],
        },
        include: {
          user: true,
        },
      })

      if (!student) {
        throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student not found')
      }

      const rows = await prisma.mentorMatch.findMany({
        where: {
          menteeId: student.userId,
          status: 'ACTIVE',
        },
        include: {
          mentor: {
            include: {
              studentProfile: true,
              coachProfile: true,
            },
          },
          mentee: {
            include: {
              studentProfile: true,
            },
          },
        },
        orderBy: { matchedAt: 'desc' },
      })

      return rows.map((row) => {
        const mentorSport =
          row.mentor.studentProfile?.sport ??
          row.mentor.coachProfile?.sport ??
          'Athletics'
        const mentorMajor =
          row.mentor.studentProfile?.major ??
          row.mentor.coachProfile?.department ??
          'Academic Support'
        const mentorYear = row.mentor.coachProfile?.title ?? 'Peer Mentor'
        const menteeMajor = student.major ?? 'Undeclared'

        const { score } = this.calculateCompatibilityScore(
          { sport: mentorSport, major: mentorMajor },
          { sport: student.sport, major: menteeMajor },
          row.focusAreas
        )

        return {
          id: row.id,
          mentorId: row.mentorId,
          menteeId: row.menteeId,
          matchedAt: row.matchedAt,
          status: (row.status === 'ACTIVE'
            ? 'ACTIVE'
            : row.status === 'COMPLETED'
              ? 'COMPLETED'
              : 'INACTIVE') as MentorMatch['status'],
          frequency: row.frequency ?? undefined,
          compatibilityScore: score,
          commonInterests: row.focusAreas ?? [],
          mentorInfo: {
            id: row.mentorId,
            name: formatUserName(row.mentor),
            email: row.mentor.email,
            sport: mentorSport,
            year: mentorYear,
            major: mentorMajor,
          },
          menteeInfo: {
            id: student.id,
            name: formatUserName(row.mentee),
            email: row.mentee.email,
            sport: student.sport,
            year: student.academicStanding ?? 'Student-Athlete',
            major: menteeMajor,
          },
        }
      })
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error getting mentor matches:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to retrieve mentor matches')
    }
  }

  async scheduleSession(data: ScheduleMentoringSessionInput): Promise<MentoringSession> {
    try {
      const scheduledAt = new Date(data.scheduledAt)
      const endTime = new Date(scheduledAt.getTime() + data.duration * 60_000)

      if (scheduledAt <= new Date()) {
        throw new AppError(
          400,
          'INVALID_TIME',
          'Session must be scheduled in the future'
        )
      }

      const mentee = await resolveStudentProfile(data.menteeId)
      if (!mentee) {
        throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student not found')
      }

      const mentorConflict = await availabilityEngine.checkConflicts(
        data.mentorId,
        scheduledAt,
        endTime
      )

      if (mentorConflict) {
        throw new AppError(
          409,
          'MENTOR_UNAVAILABLE',
          'Mentor has a scheduling conflict at this time'
        )
      }

      const menteeConflict = await availabilityEngine.checkConflicts(
        mentee.id,
        scheduledAt,
        endTime
      )

      if (menteeConflict) {
        throw new AppError(
          409,
          'MENTEE_UNAVAILABLE',
          'Mentee has a scheduling conflict at this time'
        )
      }

      const created = await prisma.calendarEvent.create({
        data: {
          userId: mentee.userId,
          title: data.topic ? `Mentoring: ${data.topic}` : 'Mentoring Session',
          description: data.notes ?? null,
          eventType: 'MEETING',
          startTime: scheduledAt,
          endTime,
          metadata: {
            kind: 'MENTORING_SESSION',
            mentorId: data.mentorId,
            menteeId: mentee.userId,
            menteeProfileId: mentee.id,
            status: 'SCHEDULED',
            topic: data.topic ?? null,
            notes: data.notes ?? null,
          },
        },
      })

      return mapCalendarEventToSession(created)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error scheduling mentoring session:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to schedule mentoring session')
    }
  }

  async cancelSession(sessionId: string, userId: string): Promise<MentoringSession> {
    try {
      const profile = await resolveStudentProfile(userId)
      const resolvedUserId = profile?.userId ?? userId

      const existing = await prisma.calendarEvent.findUnique({
        where: { id: sessionId },
      })

      if (!existing || existing.eventType !== 'MEETING') {
        throw new AppError(404, 'SESSION_NOT_FOUND', 'Mentoring session not found')
      }

      const meta = (existing.metadata ?? {}) as Record<string, unknown>
      const isAuthorized =
        existing.userId === resolvedUserId ||
        meta.mentorId === resolvedUserId ||
        meta.menteeId === resolvedUserId ||
        meta.menteeProfileId === userId

      if (!isAuthorized) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'You can only cancel your own mentoring sessions'
        )
      }

      const updated = await prisma.calendarEvent.update({
        where: { id: sessionId },
        data: {
          metadata: {
            ...meta,
            status: 'CANCELLED',
          },
        },
      })

      return mapCalendarEventToSession(updated)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error cancelling mentoring session:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to cancel mentoring session')
    }
  }

  async getSessions(userId: string): Promise<MentoringSession[]> {
    try {
      const profile = await resolveStudentProfile(userId)
      const resolvedUserId = profile?.userId ?? userId

      const events = await prisma.calendarEvent.findMany({
        where: {
          userId: resolvedUserId,
          eventType: 'MEETING',
        },
        orderBy: { startTime: 'asc' },
      })

      return events.map(mapCalendarEventToSession)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error getting mentoring sessions:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to retrieve mentoring sessions')
    }
  }

  /**
   * Deterministically calculate compatibility score between mentor and mentee
   */
  private calculateCompatibilityScore(
    mentor: { sport?: string; major?: string },
    mentee: { sport?: string; major?: string },
    focusAreas: string[] = []
  ): { score: number; commonInterests: string[] } {
    let score = 0.5
    const commonInterests: string[] = [...focusAreas]

    if (mentor.sport && mentee.sport && mentor.sport === mentee.sport) {
      score += 0.25
    }

    if (mentor.major && mentee.major && mentor.major === mentee.major) {
      score += 0.15
    }

    score += Math.min(focusAreas.length * 0.05, 0.1)

    return {
      score: Math.min(Number(score.toFixed(2)), 1.0),
      commonInterests,
    }
  }
}

export const mentoringService = new MentoringService()
