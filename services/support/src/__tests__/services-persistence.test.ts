const mockPrisma = {
  studentProfile: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  tutor: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  tutoringSession: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  studyHallAttendance: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  workshop: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  workshopRegistration: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  mentorMatch: {
    findMany: jest.fn(),
  },
  calendarEvent: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  $transaction: jest.fn(),
}

jest.mock('@aah/database', () => ({
  prisma: mockPrisma,
}))

import { availabilityEngine } from '../services/availabilityEngine'
import { tutoringService } from '../services/tutoringService'
import { studyHallService } from '../services/studyHallService'
import { workshopService } from '../services/workshopService'
import { mentoringService } from '../services/mentoringService'

describe('Support services Prisma persistence', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: typeof mockPrisma) => Promise<unknown>) =>
      fn(mockPrisma)
    )
    mockPrisma.studentProfile.findFirst.mockResolvedValue({
      id: 'profile-1',
      userId: 'user-1',
      sport: 'Basketball',
      major: 'Economics',
      academicStanding: 'GOOD_STANDING',
      athleticSchedule: null,
      user: { id: 'user-1', firstName: 'Jordan', lastName: 'Lee', email: 'jordan@school.edu' },
    })
  })

  describe('AvailabilityEngine', () => {
    it('deterministically reports no conflict when no athletic or tutoring overlaps exist (no Math.random failures)', async () => {
      const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.01)
      mockPrisma.tutoringSession.findMany.mockResolvedValue([])

      const start = new Date('2027-03-10T10:00:00.000Z')
      const end = new Date('2027-03-10T11:00:00.000Z')

      const conflict = await availabilityEngine.checkConflicts('profile-1', start, end)
      expect(conflict).toBe(false)
      randomSpy.mockRestore()
    })

    it('detects overlap with existing SCHEDULED prisma.tutoringSession records', async () => {
      mockPrisma.tutoringSession.findMany.mockResolvedValue([
        {
          scheduledAt: new Date('2027-03-10T10:30:00.000Z'),
          duration: 60,
        },
      ])

      const conflict = await availabilityEngine.checkConflicts(
        'profile-1',
        new Date('2027-03-10T10:00:00.000Z'),
        new Date('2027-03-10T11:00:00.000Z')
      )
      expect(conflict).toBe(true)
    })

    it('detects overlap with studentProfile.athleticSchedule events', async () => {
      mockPrisma.studentProfile.findFirst.mockResolvedValue({
        id: 'profile-1',
        userId: 'user-1',
        athleticSchedule: {
          events: [
            {
              startTime: '2027-03-10T14:00:00.000Z',
              endTime: '2027-03-10T16:00:00.000Z',
            },
          ],
        },
      })
      mockPrisma.tutoringSession.findMany.mockResolvedValue([])

      const conflict = await availabilityEngine.checkConflicts(
        'profile-1',
        new Date('2027-03-10T15:00:00.000Z'),
        new Date('2027-03-10T16:30:00.000Z')
      )
      expect(conflict).toBe(true)
    })

    it('computes slot endTime using duration milliseconds (not setMinutes bug)', async () => {
      mockPrisma.tutoringSession.findMany.mockResolvedValue([])

      const slots = await availabilityEngine.findOptimalTimes('tutor-1', 'profile-1', 90)
      expect(slots.length).toBeGreaterThan(0)
      for (const slot of slots) {
        const diffMinutes = (slot.endTime.getTime() - slot.startTime.getTime()) / 60_000
        expect(diffMinutes).toBe(90)
      }
    })
  })

  describe('TutoringService', () => {
    it('books a session in prisma.tutoringSession using resolved User.id and active Tutor', async () => {
      mockPrisma.tutor.findUnique.mockResolvedValue({
        id: 'tutor-1',
        userId: 'tutor-user-1',
        firstName: 'Ada',
        lastName: 'Lovelace',
        isActive: true,
      })
      mockPrisma.tutoringSession.findMany.mockResolvedValue([])
      mockPrisma.tutoringSession.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'sess-1',
        ...data,
        tutor: { firstName: 'Ada', lastName: 'Lovelace' },
        createdAt: new Date('2027-03-01T00:00:00Z'),
        updatedAt: new Date('2027-03-01T00:00:00Z'),
      }))

      const session = await tutoringService.bookSession({
        studentId: 'profile-1',
        tutorId: 'tutor-1',
        subject: 'Calculus',
        startTime: '2027-03-15T14:00:00.000Z',
        endTime: '2027-03-15T15:00:00.000Z',
        notes: 'Derivatives review',
      })

      expect(mockPrisma.tutoringSession.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            studentId: 'user-1',
            tutorId: 'tutor-1',
            subject: 'Calculus',
            duration: 60,
            status: 'SCHEDULED',
          }),
        })
      )
      expect(session.id).toBe('sess-1')
      expect(session.studentId).toBe('user-1')
      expect(session.status).toBe('SCHEDULED')
    })

    it('rejects booking when tutor does not exist or is inactive', async () => {
      mockPrisma.tutor.findUnique.mockResolvedValue({ id: 'tutor-1', isActive: false })

      await expect(
        tutoringService.bookSession({
          studentId: 'profile-1',
          tutorId: 'tutor-1',
          subject: 'Calculus',
          startTime: '2027-03-15T14:00:00.000Z',
          endTime: '2027-03-15T15:00:00.000Z',
        })
      ).rejects.toMatchObject({ statusCode: 404, code: 'TUTOR_NOT_FOUND' })
    })

    it('loads real active tutors from prisma.tutor and marks booked slots unavailable', async () => {
      mockPrisma.tutor.findMany.mockResolvedValue([
        {
          id: 'tutor-1',
          firstName: 'Grace',
          lastName: 'Hopper',
          subjects: ['Computer Science'],
          availability: {},
          totalSessions: 12,
          rating: 4.9,
          isActive: true,
        },
      ])
      mockPrisma.tutoringSession.findMany.mockResolvedValue([
        {
          tutorId: 'tutor-1',
          scheduledAt: new Date('2027-03-16T09:00:00.000Z'),
          duration: 60,
          status: 'SCHEDULED',
        },
      ])

      const availability = await tutoringService.getTutorAvailability({
        startDate: '2027-03-16T00:00:00.000Z',
        endDate: '2027-03-16T23:59:59.000Z',
      })

      expect(mockPrisma.tutor.findMany).toHaveBeenCalled()
      expect(availability).toHaveLength(1)
      expect(availability[0]!.tutorId).toBe('tutor-1')
      expect(availability[0]!.tutorName).toBe('Grace Hopper')
      expect(availability[0]!.availableSlots.length).toBeGreaterThan(0)
    })

    it('verifies ownership on cancelSession and rejects another student with 403', async () => {
      mockPrisma.tutoringSession.findUnique.mockResolvedValue({
        id: 'sess-9',
        studentId: 'other-user-99',
        tutorId: 'tutor-1',
        subject: 'Math',
        scheduledAt: new Date('2027-03-16T10:00:00.000Z'),
        duration: 60,
        status: 'SCHEDULED',
      })

      await expect(tutoringService.cancelSession('sess-9', 'profile-1')).rejects.toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN',
      })
      expect(mockPrisma.tutoringSession.update).not.toHaveBeenCalled()
    })

    it('returns student sessions from prisma.tutoringSession using resolved User.id', async () => {
      mockPrisma.tutoringSession.findMany.mockResolvedValue([
        {
          id: 'sess-2',
          studentId: 'user-1',
          tutorId: 'tutor-1',
          subject: 'Biology',
          scheduledAt: new Date('2027-03-18T11:00:00.000Z'),
          duration: 45,
          status: 'SCHEDULED',
          notes: null,
          tutor: { firstName: 'Marie', lastName: 'Curie' },
          createdAt: new Date('2027-03-01T00:00:00Z'),
          updatedAt: new Date('2027-03-01T00:00:00Z'),
        },
      ])

      const sessions = await tutoringService.getStudentSessions('profile-1')
      expect(mockPrisma.tutoringSession.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { studentId: 'user-1' },
        })
      )
      expect(sessions).toHaveLength(1)
      expect(sessions[0]!.id).toBe('sess-2')
      expect((sessions[0]!.endTime.getTime() - sessions[0]!.startTime.getTime()) / 60_000).toBe(45)
    })
  })

  describe('StudyHallService', () => {
    it('prevents duplicate open check-in when checkOutTime is null', async () => {
      mockPrisma.studyHallAttendance.findFirst.mockResolvedValue({
        id: 'att-open',
        studentId: 'user-1',
        location: 'Main Study Hall',
        checkInTime: new Date(),
        checkOutTime: null,
      })

      await expect(
        studyHallService.checkIn({ studentId: 'profile-1', location: 'Library' })
      ).rejects.toMatchObject({ statusCode: 409, code: 'ALREADY_CHECKED_IN' })
      expect(mockPrisma.studyHallAttendance.create).not.toHaveBeenCalled()
    })

    it('creates prisma.studyHallAttendance on checkIn and computes duration on checkOut', async () => {
      const checkInTime = new Date(Date.now() - 45 * 60_000)
      mockPrisma.studyHallAttendance.findFirst.mockResolvedValue(null)
      mockPrisma.studyHallAttendance.create.mockResolvedValue({
        id: 'att-1',
        studentId: 'user-1',
        location: 'Library Study Room',
        checkInTime,
        checkOutTime: null,
        duration: null,
        createdAt: checkInTime,
        updatedAt: checkInTime,
      })

      const created = await studyHallService.checkIn({
        studentId: 'profile-1',
        location: 'Library Study Room',
      })
      expect(mockPrisma.studyHallAttendance.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            studentId: 'user-1',
            location: 'Library Study Room',
          }),
        })
      )
      expect(created.wasCompleted).toBe(false)

      mockPrisma.studyHallAttendance.findUnique.mockResolvedValue({
        id: 'att-1',
        studentId: 'user-1',
        location: 'Library Study Room',
        checkInTime,
        checkOutTime: null,
        duration: null,
        createdAt: checkInTime,
        updatedAt: checkInTime,
      })
      mockPrisma.studyHallAttendance.update.mockImplementation(async ({ data }: { data: { checkOutTime: Date; duration: number } }) => ({
        id: 'att-1',
        studentId: 'user-1',
        location: 'Library Study Room',
        checkInTime,
        checkOutTime: data.checkOutTime,
        duration: data.duration,
        createdAt: checkInTime,
        updatedAt: data.checkOutTime,
      }))

      const checkedOut = await studyHallService.checkOut('att-1', 'profile-1')
      expect(checkedOut.wasCompleted).toBe(true)
      expect(checkedOut.duration).toBeGreaterThanOrEqual(44)
      expect(checkedOut.duration).toBeLessThanOrEqual(46)
    })

    it('returns activeSession in getStudentStats when student has an open check-in', async () => {
      const openTime = new Date(Date.now() - 20 * 60_000)
      mockPrisma.studyHallAttendance.findFirst.mockResolvedValue({
        id: 'att-open',
        studentId: 'user-1',
        location: 'Main Study Hall',
        checkInTime: openTime,
        checkOutTime: null,
        duration: null,
        createdAt: openTime,
        updatedAt: openTime,
      })
      mockPrisma.studyHallAttendance.findMany.mockResolvedValue([
        {
          id: 'att-open',
          studentId: 'user-1',
          location: 'Main Study Hall',
          checkInTime: openTime,
          checkOutTime: null,
          duration: null,
          createdAt: openTime,
          updatedAt: openTime,
        },
        {
          id: 'att-done',
          studentId: 'user-1',
          location: 'Main Study Hall',
          checkInTime: new Date('2027-03-01T10:00:00Z'),
          checkOutTime: new Date('2027-03-01T12:00:00Z'),
          duration: 120,
          createdAt: new Date('2027-03-01T10:00:00Z'),
          updatedAt: new Date('2027-03-01T12:00:00Z'),
        },
      ])

      const stats = await studyHallService.getStudentStats('profile-1')
      expect(stats.activeSession?.id).toBe('att-open')
      expect(stats.totalHours).toBe(2)
      expect(stats.sessionsCount).toBe(1)
    })
  })

  describe('WorkshopService', () => {
    it('registers for a workshop in a transaction, incrementing Workshop.enrolled', async () => {
      const workshopRow = {
        id: 'ws-1',
        title: 'Time Management',
        description: 'Balance classes and practice',
        category: 'TIME_MANAGEMENT',
        instructor: 'Dr. Martinez',
        scheduledAt: new Date('2027-04-01T15:00:00Z'),
        duration: 60,
        location: 'Room 101',
        capacity: 20,
        enrolled: 5,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      }
      mockPrisma.workshop.findUnique.mockResolvedValue(workshopRow)
      mockPrisma.workshopRegistration.findFirst.mockResolvedValue(null)
      mockPrisma.workshop.update.mockResolvedValue({ ...workshopRow, enrolled: 6 })
      mockPrisma.workshopRegistration.create.mockResolvedValue({
        id: 'reg-1',
        studentId: 'user-1',
        workshopId: 'ws-1',
        status: 'REGISTERED',
        registeredAt: new Date(),
        updatedAt: new Date(),
        workshop: { ...workshopRow, enrolled: 6 },
      })

      const reg = await workshopService.registerForWorkshop({
        studentId: 'profile-1',
        workshopId: 'ws-1',
      })

      expect(mockPrisma.$transaction).toHaveBeenCalled()
      expect(mockPrisma.workshop.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ws-1' },
          data: { enrolled: { increment: 1 } },
        })
      )
      expect(reg.id).toBe('reg-1')
      expect(reg.workshop?.registered).toBe(6)
    })

    it('rejects registration when workshop is at capacity (409 WORKSHOP_FULL)', async () => {
      mockPrisma.workshop.findUnique.mockResolvedValue({
        id: 'ws-full',
        capacity: 10,
        enrolled: 10,
        isActive: true,
      })
      mockPrisma.workshopRegistration.findFirst.mockResolvedValue(null)

      await expect(
        workshopService.registerForWorkshop({ studentId: 'profile-1', workshopId: 'ws-full' })
      ).rejects.toMatchObject({ statusCode: 409, code: 'WORKSHOP_FULL' })
    })

    it('cancels registration in a transaction, verifying ownership and decrementing Workshop.enrolled', async () => {
      const workshopRow = {
        id: 'ws-1',
        title: 'Time Management',
        description: 'Desc',
        category: 'TIME_MANAGEMENT',
        instructor: 'Dr. Martinez',
        scheduledAt: new Date('2027-04-01T15:00:00Z'),
        duration: 60,
        location: 'Room 101',
        capacity: 20,
        enrolled: 6,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      }
      mockPrisma.workshopRegistration.findUnique.mockResolvedValue({
        id: 'reg-1',
        studentId: 'user-1',
        workshopId: 'ws-1',
        status: 'REGISTERED',
        registeredAt: new Date(),
        updatedAt: new Date(),
        workshop: workshopRow,
      })
      mockPrisma.workshopRegistration.update.mockResolvedValue({
        id: 'reg-1',
        studentId: 'user-1',
        workshopId: 'ws-1',
        status: 'CANCELLED',
        registeredAt: new Date(),
        updatedAt: new Date(),
        workshop: { ...workshopRow, enrolled: 5 },
      })
      mockPrisma.workshop.update.mockResolvedValue({ ...workshopRow, enrolled: 5 })

      const cancelled = await workshopService.cancelRegistration('reg-1', 'profile-1')
      expect(mockPrisma.$transaction).toHaveBeenCalled()
      expect(mockPrisma.workshop.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ws-1' },
          data: { enrolled: { decrement: 1 } },
        })
      )
      expect(cancelled.status).toBe('CANCELLED')
    })
  })

  describe('MentoringService', () => {
    it('loads real active mentor matches from prisma.mentorMatch using resolved User.id', async () => {
      mockPrisma.mentorMatch.findMany.mockResolvedValue([
        {
          id: 'match-1',
          mentorId: 'mentor-user-1',
          menteeId: 'user-1',
          status: 'ACTIVE',
          matchedAt: new Date('2027-01-10T00:00:00Z'),
          frequency: 'WEEKLY',
          focusAreas: ['Time Management', 'Leadership'],
          mentor: {
            id: 'mentor-user-1',
            firstName: 'Alex',
            lastName: 'Morgan',
            email: 'alex.morgan@school.edu',
            studentProfile: { sport: 'Basketball', major: 'Economics' },
            coachProfile: null,
          },
          mentee: {
            id: 'user-1',
            firstName: 'Jordan',
            lastName: 'Lee',
            email: 'jordan@school.edu',
            studentProfile: { sport: 'Basketball', major: 'Economics' },
          },
        },
      ])

      const matches = await mentoringService.getMentorMatches('profile-1')
      expect(mockPrisma.mentorMatch.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { menteeId: 'user-1', status: 'ACTIVE' },
        })
      )
      expect(matches).toHaveLength(1)
      expect(matches[0]!.mentorInfo.name).toBe('Alex Morgan')
      expect(matches[0]!.mentorInfo.email).toBe('alex.morgan@school.edu')
    })

    it('persists mentoring sessions in prisma.calendarEvent with eventType MEETING', async () => {
      mockPrisma.tutoringSession.findMany.mockResolvedValue([])
      const scheduledAt = new Date(Date.now() + 48 * 60 * 60 * 1000)
      mockPrisma.calendarEvent.create.mockResolvedValue({
        id: 'evt-1',
        userId: 'user-1',
        title: 'Mentoring: Midterm prep',
        description: 'Discuss study plan',
        eventType: 'MEETING',
        startTime: scheduledAt,
        endTime: new Date(scheduledAt.getTime() + 45 * 60_000),
        metadata: {
          kind: 'MENTORING_SESSION',
          mentorId: 'mentor-user-1',
          menteeId: 'user-1',
          status: 'SCHEDULED',
          topic: 'Midterm prep',
          notes: 'Discuss study plan',
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      })

      const session = await mentoringService.scheduleSession({
        mentorId: 'mentor-user-1',
        menteeId: 'profile-1',
        scheduledAt: scheduledAt.toISOString(),
        duration: 45,
        topic: 'Midterm prep',
        notes: 'Discuss study plan',
      })

      expect(mockPrisma.calendarEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-1',
            eventType: 'MEETING',
          }),
        })
      )
      expect(session.id).toBe('evt-1')
      expect(session.status).toBe('SCHEDULED')
    })
  })
})
