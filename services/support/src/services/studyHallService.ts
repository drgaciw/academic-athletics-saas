import { prisma } from '@aah/database'
import {
  IStudyHallService,
  StudyHallAttendance,
  StudyHallStats,
  StudyHallCheckInInput,
} from '../types'
import { AppError } from '../middleware/errorHandler'
import { resolveStudentUserId } from './studentResolver'

const DEFAULT_REQUIRED_WEEKLY_HOURS = 10

type PrismaStudyHallRow = {
  id: string
  studentId: string
  location: string
  checkInTime: Date
  checkOutTime: Date | null
  duration: number | null
  createdAt: Date
  updatedAt: Date
}

function mapAttendance(row: PrismaStudyHallRow): StudyHallAttendance {
  return {
    id: row.id,
    studentId: row.studentId,
    location: row.location,
    checkInTime: row.checkInTime,
    checkOutTime: row.checkOutTime ?? undefined,
    duration: row.duration ?? undefined,
    wasCompleted: row.checkOutTime !== null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export class StudyHallService implements IStudyHallService {
  async checkIn(data: StudyHallCheckInInput): Promise<StudyHallAttendance> {
    try {
      const resolvedUserId = await resolveStudentUserId(data.studentId)

      const activeSession = await prisma.studyHallAttendance.findFirst({
        where: {
          studentId: resolvedUserId,
          checkOutTime: null,
        },
      })

      if (activeSession) {
        throw new AppError(
          409,
          'ALREADY_CHECKED_IN',
          'Student is already checked in to a study hall'
        )
      }

      const created = await prisma.studyHallAttendance.create({
        data: {
          studentId: resolvedUserId,
          location: data.location,
          checkInTime: new Date(),
        },
      })

      return mapAttendance(created)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error checking in to study hall:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to check in to study hall')
    }
  }

  async checkOut(attendanceId: string, studentId: string): Promise<StudyHallAttendance> {
    try {
      const resolvedUserId = await resolveStudentUserId(studentId)

      const existing = await prisma.studyHallAttendance.findUnique({
        where: { id: attendanceId },
      })

      if (!existing) {
        throw new AppError(
          404,
          'ATTENDANCE_NOT_FOUND',
          'Study hall attendance record not found'
        )
      }

      if (existing.studentId !== resolvedUserId) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'You can only check out of your own study hall session'
        )
      }

      if (existing.checkOutTime !== null) {
        throw new AppError(
          409,
          'ALREADY_CHECKED_OUT',
          'Study hall session is already checked out'
        )
      }

      const checkOutTime = new Date()
      const duration = Math.max(
        0,
        Math.round((checkOutTime.getTime() - new Date(existing.checkInTime).getTime()) / 60_000)
      )

      const updated = await prisma.studyHallAttendance.update({
        where: { id: attendanceId },
        data: {
          checkOutTime,
          duration,
        },
      })

      return mapAttendance(updated)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error checking out from study hall:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to check out from study hall')
    }
  }

  async getAttendanceRecords(
    studentId: string,
    limit: number = 10
  ): Promise<StudyHallAttendance[]> {
    try {
      const resolvedUserId = await resolveStudentUserId(studentId)

      const rows = await prisma.studyHallAttendance.findMany({
        where: { studentId: resolvedUserId },
        orderBy: { checkInTime: 'desc' },
        take: limit,
      })

      return rows.map(mapAttendance)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error getting attendance records:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to retrieve attendance records')
    }
  }

  async getStudentStats(studentId: string): Promise<StudyHallStats> {
    try {
      const resolvedUserId = await resolveStudentUserId(studentId)

      const [activeRow, rows] = await Promise.all([
        prisma.studyHallAttendance.findFirst({
          where: { studentId: resolvedUserId, checkOutTime: null },
          orderBy: { checkInTime: 'desc' },
        }),
        prisma.studyHallAttendance.findMany({
          where: { studentId: resolvedUserId },
          orderBy: { checkInTime: 'desc' },
          take: 25,
        }),
      ])

      const completedSessions = rows.filter((row) => row.checkOutTime !== null)
      const totalMinutes = completedSessions.reduce(
        (sum, row) => sum + (row.duration ?? 0),
        0
      )

      const totalHours = totalMinutes / 60
      const requiredHours = DEFAULT_REQUIRED_WEEKLY_HOURS
      const completionPercentage = Math.min((totalHours / requiredHours) * 100, 100)
      const averageSessionDuration =
        completedSessions.length > 0 ? totalMinutes / completedSessions.length : 0

      return {
        studentId,
        totalHours,
        requiredHours,
        completionPercentage,
        sessionsCount: completedSessions.length,
        averageSessionDuration,
        activeSession: activeRow ? mapAttendance(activeRow) : null,
        recentSessions: rows.slice(0, 5).map(mapAttendance),
      }
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error getting student stats:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to retrieve student statistics')
    }
  }
}

export const studyHallService = new StudyHallService()
