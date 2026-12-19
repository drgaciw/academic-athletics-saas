import { prisma } from '@aah/database'
import { IAvailabilityEngine, TimeSlot } from '../types'
import { AppError } from '../middleware/errorHandler'
import { resolveStudentProfile } from './studentResolver'

interface AthleticScheduleEvent {
  startTime?: string
  endTime?: string
}

function extractAthleticEvents(athleticSchedule: unknown): AthleticScheduleEvent[] {
  if (!athleticSchedule) return []
  if (Array.isArray(athleticSchedule)) {
    return athleticSchedule as AthleticScheduleEvent[]
  }
  if (
    typeof athleticSchedule === 'object' &&
    athleticSchedule !== null &&
    Array.isArray((athleticSchedule as { events?: AthleticScheduleEvent[] }).events)
  ) {
    return (athleticSchedule as { events: AthleticScheduleEvent[] }).events
  }
  return []
}

export class AvailabilityEngine implements IAvailabilityEngine {
  /**
   * Find optimal meeting times between a tutor and student
   */
  async findOptimalTimes(
    tutorId: string,
    studentId: string,
    duration: number,
    preferredDays?: string[]
  ): Promise<TimeSlot[]> {
    try {
      const startDate = new Date()
      const endDate = new Date(startDate.getTime() + 14 * 24 * 60 * 60 * 1000)

      const optimalSlots: TimeSlot[] = []

      const studentProfile = await resolveStudentProfile(studentId)

      if (!studentProfile) {
        throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student not found')
      }

      const currentDate = new Date(startDate)

      while (currentDate <= endDate && optimalSlots.length < 20) {
        const dayOfWeek = currentDate.toLocaleDateString('en-US', { weekday: 'long' })

        if (preferredDays && preferredDays.length > 0 && !preferredDays.includes(dayOfWeek)) {
          currentDate.setDate(currentDate.getDate() + 1)
          continue
        }

        if (currentDate.getDay() === 0 || currentDate.getDay() === 6) {
          currentDate.setDate(currentDate.getDate() + 1)
          continue
        }

        for (let hour = 9; hour < 20 && optimalSlots.length < 20; hour++) {
          const slotStart = new Date(currentDate)
          slotStart.setHours(hour, 0, 0, 0)

          const slotEnd = new Date(slotStart.getTime() + duration * 60_000)

          const hasConflict =
            (await this.checkConflicts(studentProfile.userId, slotStart, slotEnd)) ||
            (await this.checkConflicts(tutorId, slotStart, slotEnd))

          if (!hasConflict) {
            optimalSlots.push({
              startTime: slotStart,
              endTime: slotEnd,
              isAvailable: true,
            })
          }
        }

        currentDate.setDate(currentDate.getDate() + 1)
      }

      return optimalSlots.slice(0, 20)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error finding optimal times:', error)
      throw new AppError(500, 'SCHEDULING_ERROR', 'Failed to find optimal times')
    }
  }

  /**
   * Check if a user (student or tutor) has scheduling conflicts for a given time range
   */
  async checkConflicts(
    userId: string,
    startTime: Date,
    endTime: Date
  ): Promise<boolean> {
    try {
      const studentProfile = await resolveStudentProfile(userId)

      if (studentProfile?.athleticSchedule) {
        const events = extractAthleticEvents(studentProfile.athleticSchedule)
        for (const event of events) {
          if (!event.startTime || !event.endTime) continue
          const eventStart = new Date(event.startTime)
          const eventEnd = new Date(event.endTime)
          if (Number.isNaN(eventStart.getTime()) || Number.isNaN(eventEnd.getTime())) {
            continue
          }

          if (this.timesOverlap(startTime, endTime, eventStart, eventEnd)) {
            return true
          }
        }
      }

      const resolvedUserId = studentProfile?.userId ?? userId
      const existingSessions = await prisma.tutoringSession.findMany({
        where: {
          status: 'SCHEDULED',
          scheduledAt: { lt: endTime },
          OR: [
            { studentId: resolvedUserId },
            { tutorId: userId },
            { userId: resolvedUserId },
          ],
        },
        select: {
          scheduledAt: true,
          duration: true,
        },
      })

      for (const session of existingSessions) {
        const sessionStart = new Date(session.scheduledAt)
        const sessionEnd = new Date(sessionStart.getTime() + session.duration * 60_000)
        if (this.timesOverlap(startTime, endTime, sessionStart, sessionEnd)) {
          return true
        }
      }

      return false
    } catch (error) {
      console.error('Error checking conflicts:', error)
      return true
    }
  }

  /**
   * Helper function to check if two time ranges overlap
   */
  private timesOverlap(
    start1: Date,
    end1: Date,
    start2: Date,
    end2: Date
  ): boolean {
    return start1 < end2 && start2 < end1
  }

  /**
   * Get a user's free time blocks for a given date range
   */
  async getFreeTimeBlocks(
    userId: string,
    startDate: Date,
    endDate: Date
  ): Promise<TimeSlot[]> {
    try {
      const freeBlocks: TimeSlot[] = []
      const currentDate = new Date(startDate)

      while (currentDate <= endDate) {
        for (let hour = 8; hour < 22; hour++) {
          const blockStart = new Date(currentDate)
          blockStart.setHours(hour, 0, 0, 0)

          const blockEnd = new Date(blockStart.getTime() + 60 * 60_000)

          const hasConflict = await this.checkConflicts(userId, blockStart, blockEnd)

          if (!hasConflict) {
            freeBlocks.push({
              startTime: blockStart,
              endTime: blockEnd,
              isAvailable: true,
            })
          }
        }

        currentDate.setDate(currentDate.getDate() + 1)
      }

      return freeBlocks
    } catch (error) {
      console.error('Error getting free time blocks:', error)
      throw new AppError(500, 'SCHEDULING_ERROR', 'Failed to get free time blocks')
    }
  }

  /**
   * Calculate optimal meeting duration based on session type
   */
  getOptimalDuration(sessionType: 'tutoring' | 'mentoring' | 'study-group'): number {
    switch (sessionType) {
      case 'tutoring':
        return 60
      case 'mentoring':
        return 45
      case 'study-group':
        return 120
      default:
        return 60
    }
  }

  /**
   * Suggest alternative times if preferred time is not available
   */
  async suggestAlternatives(
    userId: string,
    preferredTime: Date,
    duration: number,
    count: number = 5
  ): Promise<TimeSlot[]> {
    try {
      const alternatives: TimeSlot[] = []
      const searchStart = new Date(preferredTime.getTime() - 2 * 60 * 60_000)
      const searchEnd = new Date(preferredTime.getTime() + 7 * 24 * 60 * 60_000)

      const freeBlocks = await this.getFreeTimeBlocks(userId, searchStart, searchEnd)

      for (const block of freeBlocks) {
        const blockDuration = (block.endTime.getTime() - block.startTime.getTime()) / 60_000

        if (blockDuration >= duration) {
          alternatives.push(block)

          if (alternatives.length >= count) {
            break
          }
        }
      }

      return alternatives
    } catch (error) {
      console.error('Error suggesting alternatives:', error)
      throw new AppError(500, 'SCHEDULING_ERROR', 'Failed to suggest alternative times')
    }
  }
}

export const availabilityEngine = new AvailabilityEngine()
