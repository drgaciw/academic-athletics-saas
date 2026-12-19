const mockUserFindFirst = jest.fn()
const mockStudentFindMany = jest.fn()
const mockStudentFindFirst = jest.fn()

jest.mock('@aah/database', () => ({
  prisma: {
    user: {
      findFirst: (...args: unknown[]) => mockUserFindFirst(...args),
    },
    studentProfile: {
      findMany: (...args: unknown[]) => mockStudentFindMany(...args),
      findFirst: (...args: unknown[]) => mockStudentFindFirst(...args),
    },
  },
}))

import { getCoachDashboardData, getCoachStudentDetail } from '../queries'

describe('Coach Prisma data queries', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('returns null when user is not a COACH', async () => {
    mockUserFindFirst.mockResolvedValue(null)
    expect(await getCoachDashboardData('clerk_student_1')).toBeNull()
    expect(mockStudentFindMany).not.toHaveBeenCalled()
  })

  it('computes real roster metrics, GPA average (skipping nulls), pendingCount, highAlerts, and unresolved alert filter', async () => {
    mockUserFindFirst.mockResolvedValue({
      id: 'coach-user-1',
      coachProfile: { sport: 'Soccer', teams: ["Men's Soccer"] },
    })
    mockStudentFindMany.mockResolvedValue([
      {
        id: 'sp-1',
        studentId: 'SA101',
        sport: 'Soccer',
        team: "Men's Soccer",
        gpa: 3.6,
        creditHours: 64,
        eligibilityStatus: '  eligible ',
        academicStanding: 'GOOD_STANDING',
        user: { firstName: 'Jordan', lastName: 'Fields' },
        alerts: [],
      },
      {
        id: 'sp-2',
        studentId: 'SA102',
        sport: 'Soccer',
        team: "Men's Soccer",
        gpa: 2.2,
        creditHours: 36,
        eligibilityStatus: 'at risk',
        academicStanding: 'WARNING',
        user: { firstName: 'Alex', lastName: 'Rivera' },
        alerts: [
          { id: 'a1', severity: 'CRITICAL', status: 'ACTIVE' },
          { id: 'a2', severity: 'MEDIUM', status: 'ACKNOWLEDGED' },
        ],
      },
      {
        id: 'sp-3',
        studentId: 'SA103',
        sport: 'Soccer',
        team: "Men's Soccer",
        gpa: null,
        creditHours: 12,
        eligibilityStatus: 'INELIGIBLE',
        academicStanding: 'PROBATION',
        user: { firstName: 'Sam', lastName: 'Lee' },
        alerts: [{ id: 'a3', severity: 'HIGH', status: 'ACTIVE' }],
      },
      {
        id: 'sp-4',
        studentId: 'SA104',
        sport: 'Soccer',
        team: "Men's Soccer",
        gpa: null,
        creditHours: 15,
        eligibilityStatus: 'pending-review',
        academicStanding: 'GOOD_STANDING',
        user: { firstName: null, lastName: null },
        alerts: [],
      },
    ])

    const data = await getCoachDashboardData('clerk_coach_1')
    expect(data).not.toBeNull()
    expect(data!.hasProfile).toBe(true)
    expect(data!.totalStudents).toBe(4)
    expect(data!.eligibleCount).toBe(1)
    expect(data!.atRiskCount).toBe(1)
    expect(data!.ineligibleCount).toBe(1)
    expect(data!.pendingCount).toBe(1)
    expect(data!.averageGpa).toBeCloseTo(2.9, 2)
    expect(data!.eligibilityRate).toBeCloseTo(25, 1)
    expect(data!.activeAlerts).toBe(3)
    expect(data!.criticalAlerts).toBe(1)
    expect(data!.highAlerts).toBe(1)
    expect(data!.students).toHaveLength(4)
    expect(data!.students[3].name).toBe('SA104')

    expect(mockStudentFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          alerts: expect.objectContaining({
            where: { status: { in: ['ACTIVE', 'ACKNOWLEDGED'] } },
          }),
        }),
      })
    )
  })

  it('returns averageGpa as null (not 0) when no students have a GPA and handles missing profile', async () => {
    mockUserFindFirst.mockResolvedValue({
      id: 'coach-user-1',
      coachProfile: null,
    })

    const noProfileData = await getCoachDashboardData('clerk_coach_1')
    expect(noProfileData).not.toBeNull()
    expect(noProfileData!.hasProfile).toBe(false)
    expect(noProfileData!.totalStudents).toBe(0)
    expect(noProfileData!.averageGpa).toBeNull()
    expect(noProfileData!.eligibilityRate).toBe(0)
    expect(noProfileData!.highAlerts).toBe(0)
    expect(noProfileData!.pendingCount).toBe(0)
    expect(mockStudentFindMany).not.toHaveBeenCalled()
  })

  it('enforces least-privilege team scoping: rejects blank sport and excludes team: null when coach has teams', async () => {
    mockUserFindFirst.mockResolvedValue({
      id: 'coach-user-1',
      coachProfile: { sport: '  ', teams: ['Varsity'] },
    })
    const blankSport = await getCoachDashboardData('clerk_coach_1')
    expect(blankSport!.totalStudents).toBe(0)
    expect(mockStudentFindMany).not.toHaveBeenCalled()

    mockUserFindFirst.mockResolvedValue({
      id: 'coach-user-1',
      coachProfile: { sport: ' Soccer ', teams: [" Men's Soccer "] },
    })
    mockStudentFindMany.mockResolvedValue([
      {
        id: 'sp-in',
        studentId: 'SA201',
        sport: 'Soccer',
        team: "Men's Soccer",
        gpa: 3.4,
        creditHours: 30,
        eligibilityStatus: 'ELIGIBLE',
        academicStanding: 'GOOD_STANDING',
        user: { firstName: 'In', lastName: 'Scope' },
        alerts: [],
      },
      {
        id: 'sp-null-team',
        studentId: 'SA202',
        sport: 'Soccer',
        team: null,
        gpa: 3.2,
        creditHours: 30,
        eligibilityStatus: 'ELIGIBLE',
        academicStanding: 'GOOD_STANDING',
        user: { firstName: 'Null', lastName: 'Team' },
        alerts: [],
      },
    ])

    const scoped = await getCoachDashboardData('clerk_coach_1')
    expect(scoped!.students.map((s) => s.studentId)).toEqual(['SA201'])
  })

  it('scopes getCoachStudentDetail to coach sport/team, formats null names cleanly, and includes progressReports & interventionPlans', async () => {
    mockUserFindFirst.mockResolvedValue({
      id: 'coach-user-1',
      coachProfile: { sport: 'Soccer', teams: ["Men's Soccer"] },
    })
    mockStudentFindFirst.mockResolvedValue({
      id: 'sp-other',
      studentId: 'BB001',
      sport: 'Basketball',
      team: 'Varsity',
      user: { firstName: 'Other', lastName: 'Player', email: 'other@oru.edu' },
      alerts: [],
      complianceRecords: [],
      progressReports: [],
      interventionPlans: [],
    })

    const blocked = await getCoachStudentDetail('clerk_coach_1', 'BB001')
    expect(blocked).toBeNull()

    const now = new Date('2026-04-01T12:00:00.000Z')
    mockStudentFindFirst.mockResolvedValue({
      id: 'sp-1',
      studentId: 'SA101',
      sport: 'Soccer',
      team: "Men's Soccer",
      major: 'Kinesiology',
      gpa: 3.5,
      creditHours: 45,
      eligibilityStatus: 'ELIGIBLE',
      academicStanding: 'GOOD_STANDING',
      advisor: 'Dr. Reed',
      user: { firstName: null, lastName: null, email: 'sa101@oru.edu' },
      alerts: [],
      complianceRecords: [],
      progressReports: [
        {
          id: 'pr-1',
          courseId: 'KIN-201',
          courseName: 'Biomechanics',
          instructor: 'Prof. Kim',
          term: 'Spring',
          academicYear: '2026',
          currentGrade: 'B+',
          attendance: 'GOOD',
          effort: 'EXCELLENT',
          comments: 'Consistent work',
          concerns: [],
          submittedAt: now,
        },
      ],
      interventionPlans: [
        {
          id: 'ip-1',
          planType: 'ACADEMIC',
          title: 'Weekly Study Hall',
          description: '6 hours weekly study hall',
          status: 'ACTIVE',
          startDate: now,
          endDate: null,
        },
      ],
    })

    const detail = await getCoachStudentDetail('clerk_coach_1', 'SA101')
    expect(detail).not.toBeNull()
    expect(detail!.name).toBe('SA101')
    expect(detail!.name).not.toContain('null')
    expect(detail!.progressReports).toHaveLength(1)
    expect(detail!.progressReports[0]).toMatchObject({
      id: 'pr-1',
      courseName: 'Biomechanics',
      currentGrade: 'B+',
      submittedAt: now.toISOString(),
    })
    expect(detail!.interventionPlans).toHaveLength(1)
    expect(detail!.interventionPlans[0]).toMatchObject({
      id: 'ip-1',
      title: 'Weekly Study Hall',
      status: 'ACTIVE',
      startDate: now.toISOString(),
    })
  })
})
