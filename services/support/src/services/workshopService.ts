import { prisma } from '@aah/database'
import {
  IWorkshopService,
  Workshop,
  WorkshopRegistration,
  WorkshopRegistrationInput,
} from '../types'
import { AppError } from '../middleware/errorHandler'
import { resolveStudentUserId } from './studentResolver'

type PrismaWorkshopRow = {
  id: string
  title: string
  description: string
  category: string
  instructor: string
  scheduledAt: Date
  duration: number
  location: string | null
  capacity: number
  enrolled: number
  createdAt: Date
  updatedAt: Date
}

type PrismaRegistrationRow = {
  id: string
  studentId: string
  workshopId: string
  status: string
  registeredAt: Date
  updatedAt: Date
  workshop?: PrismaWorkshopRow | null
}

function mapWorkshop(row: PrismaWorkshopRow): Workshop {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    scheduledAt: row.scheduledAt,
    duration: row.duration,
    location: row.location ?? 'TBD',
    capacity: row.capacity,
    registered: row.enrolled,
    available: Math.max(0, row.capacity - row.enrolled),
    instructor: row.instructor,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function mapRegistration(row: PrismaRegistrationRow): WorkshopRegistration {
  return {
    id: row.id,
    studentId: row.studentId,
    workshopId: row.workshopId,
    status: row.status as WorkshopRegistration['status'],
    registeredAt: row.registeredAt,
    updatedAt: row.updatedAt,
    workshop: row.workshop ? mapWorkshop(row.workshop) : undefined,
  }
}

export class WorkshopService implements IWorkshopService {
  async registerForWorkshop(data: WorkshopRegistrationInput): Promise<WorkshopRegistration> {
    try {
      const resolvedUserId = await resolveStudentUserId(data.studentId)

      return await prisma.$transaction(async (tx) => {
        const workshop = await tx.workshop.findUnique({
          where: { id: data.workshopId },
        })

        if (!workshop || !workshop.isActive) {
          throw new AppError(404, 'WORKSHOP_NOT_FOUND', 'Workshop not found')
        }

        const existing = await tx.workshopRegistration.findFirst({
          where: {
            workshopId: data.workshopId,
            studentId: resolvedUserId,
          },
        })

        if (existing && existing.status === 'REGISTERED') {
          throw new AppError(
            409,
            'ALREADY_REGISTERED',
            'Student is already registered for this workshop'
          )
        }

        if (workshop.enrolled >= workshop.capacity) {
          throw new AppError(
            409,
            'WORKSHOP_FULL',
            'Workshop has reached maximum capacity'
          )
        }

        await tx.workshop.update({
          where: { id: workshop.id },
          data: { enrolled: { increment: 1 } },
        })

        const registration = existing
          ? await tx.workshopRegistration.update({
              where: { id: existing.id },
              data: {
                status: 'REGISTERED',
                registeredAt: new Date(),
              },
              include: { workshop: true },
            })
          : await tx.workshopRegistration.create({
              data: {
                studentId: resolvedUserId,
                workshopId: data.workshopId,
                status: 'REGISTERED',
              },
              include: { workshop: true },
            })

        return mapRegistration(registration)
      })
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error registering for workshop:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to register for workshop')
    }
  }

  async cancelRegistration(
    registrationId: string,
    studentId: string
  ): Promise<WorkshopRegistration> {
    try {
      const resolvedUserId = await resolveStudentUserId(studentId)

      return await prisma.$transaction(async (tx) => {
        const existing = await tx.workshopRegistration.findUnique({
          where: { id: registrationId },
          include: { workshop: true },
        })

        if (!existing) {
          throw new AppError(
            404,
            'REGISTRATION_NOT_FOUND',
            'Workshop registration not found'
          )
        }

        if (existing.studentId !== resolvedUserId) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'You can only cancel your own workshop registration'
          )
        }

        if (existing.status === 'CANCELLED') {
          throw new AppError(
            409,
            'ALREADY_CANCELLED',
            'Workshop registration is already cancelled'
          )
        }

        if (existing.workshop.enrolled > 0) {
          await tx.workshop.update({
            where: { id: existing.workshopId },
            data: { enrolled: { decrement: 1 } },
          })
        }

        const updated = await tx.workshopRegistration.update({
          where: { id: registrationId },
          data: { status: 'CANCELLED' },
          include: { workshop: true },
        })

        return mapRegistration(updated)
      })
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error cancelling workshop registration:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to cancel workshop registration')
    }
  }

  async getAvailableWorkshops(): Promise<Workshop[]> {
    try {
      const rows = await prisma.workshop.findMany({
        where: {
          isActive: true,
          scheduledAt: { gte: new Date() },
        },
        orderBy: { scheduledAt: 'asc' },
      })

      return rows.map(mapWorkshop)
    } catch (error) {
      console.error('Error getting available workshops:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to retrieve available workshops')
    }
  }

  async getStudentRegistrations(studentId: string): Promise<WorkshopRegistration[]> {
    try {
      const resolvedUserId = await resolveStudentUserId(studentId)

      const rows = await prisma.workshopRegistration.findMany({
        where: { studentId: resolvedUserId },
        include: { workshop: true },
        orderBy: { registeredAt: 'desc' },
      })

      return rows.map(mapRegistration)
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      console.error('Error getting student registrations:', error)
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to retrieve student registrations')
    }
  }
}

export const workshopService = new WorkshopService()
