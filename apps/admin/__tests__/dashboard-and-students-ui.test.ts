const mockAuth = jest.fn()
const mockFindUnique = jest.fn()
const mockUserFindMany = jest.fn()
const mockTutoringCount = jest.fn()
const mockNotFound = jest.fn((): never => {
  throw new Error('NEXT_NOT_FOUND')
})
const mockRedirect = jest.fn((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`)
})

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    user: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      findMany: (...args: unknown[]) => mockUserFindMany(...args),
    },
    tutoringSession: {
      count: (...args: unknown[]) => mockTutoringCount(...args),
    },
  },
  Prisma: {},
}))

jest.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
  notFound: () => mockNotFound(),
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: 'Link',
}))

jest.mock('@aah/ui', () => ({
  Card: 'Card',
  CardHeader: 'CardHeader',
  CardTitle: 'CardTitle',
  CardDescription: 'CardDescription',
  CardContent: 'CardContent',
  Button: 'Button',
}))

jest.mock('../components/students/StudentForm', () => ({
  StudentForm: 'StudentForm',
}))

jest.mock('../components/students/DeleteStudentButton', () => ({
  DeleteStudentButton: 'DeleteStudentButton',
}))

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import AdminDashboardPage from '../app/dashboard/page'
import StudentsPage from '../app/students/page'
import StudentDetailPage from '../app/students/[id]/page'
import EditStudentPage from '../app/students/[id]/edit/page'

describe('Admin dashboard analytics, students list, and detail/edit pages', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockAuth.mockResolvedValue({ userId: 'clerk_admin_1' })
    mockFindUnique.mockResolvedValue({ role: 'ADMIN' })
    mockTutoringCount.mockResolvedValue(5)
  })

  it('computes mutually exclusive eligible vs at-risk counts from latest record or profile fallback', async () => {
    mockUserFindMany.mockResolvedValue([
      {
        id: 's1',
        studentProfile: {
          gpa: 3.4,
          eligibilityStatus: 'ELIGIBLE',
          complianceRecords: [{ isEligible: true, cumulativeGpa: 3.4 }],
        },
      },
      {
        id: 's2',
        studentProfile: {
          gpa: 2.1,
          eligibilityStatus: 'INELIGIBLE',
          complianceRecords: [{ isEligible: false, cumulativeGpa: 2.1 }],
        },
      },
      {
        id: 's3',
        studentProfile: {
          gpa: 2.3,
          eligibilityStatus: 'ELIGIBLE',
          // Low GPA even though isEligible is true — must NOT be double-counted in both!
          complianceRecords: [{ isEligible: true, cumulativeGpa: 2.3 }],
        },
      },
      {
        id: 's4',
        studentProfile: {
          gpa: 3.6,
          eligibilityStatus: 'ELIGIBLE',
          // No compliance records — falls back to profile eligibilityStatus
          complianceRecords: [],
        },
      },
    ])

    const tree = await AdminDashboardPage()
    const serialized = JSON.stringify(tree)

    // Total = 4, Eligible = 2 (s1, s4) -> 50.0%, At-Risk = 2 (s2, s3)
    expect(serialized).toContain('50.0')
    expect(serialized).not.toContain('75.0')
    expect(serialized).toContain('"href":"/students"')
    expect(serialized).toContain('"href":"/programs"')
    expect(serialized).toContain('"href":"/students/new"')
    expect(serialized).not.toContain('/admin/students')
    expect(serialized).not.toContain('/admin/programs')
  })

  it('renders students list with profile fallbacks, empty state, and Next Link', async () => {
    mockUserFindMany.mockResolvedValue([
      {
        id: 's_new',
        firstName: 'Alex',
        lastName: 'Rivera',
        email: 'alex@uni.edu',
        studentProfile: {
          gpa: 3.75,
          creditHours: 15,
          eligibilityStatus: 'ELIGIBLE',
          complianceRecords: [],
        },
      },
      {
        id: 's_zero',
        firstName: 'Jordan',
        lastName: 'Lee',
        email: 'jordan@uni.edu',
        studentProfile: {
          gpa: 0,
          creditHours: 0,
          eligibilityStatus: 'INELIGIBLE',
          complianceRecords: [],
        },
      },
    ])

    const tree = await StudentsPage()
    const serialized = JSON.stringify(tree)

    expect(serialized).toContain('3.75')
    expect(serialized).toContain('15')
    expect(serialized).toContain('0.00')
    expect(serialized).toContain('Eligible')
    expect(serialized).toContain('Ineligible')
    expect(serialized).toContain('"href":"/students/s_new"')
    expect(serialized).not.toContain('/admin/students/s_new')

    mockUserFindMany.mockResolvedValue([])
    const emptyTree = await StudentsPage()
    expect(JSON.stringify(emptyTree)).toMatch(/no students found/i)
  })

  it('propagates DB errors instead of masking them as 404 on student detail and edit pages', async () => {
    // First call in requireAdminPageAccess (admin check), second in getStudent's requireAdminActionAccess, third in prisma.user.findUnique(student)
    mockFindUnique
      .mockResolvedValueOnce({ role: 'ADMIN' })
      .mockResolvedValueOnce({ role: 'ADMIN' })
      .mockRejectedValueOnce(new Error('DB connection lost'))

    await expect(
      StudentDetailPage({ params: Promise.resolve({ id: 's1' }) })
    ).rejects.toThrow('DB connection lost')
    expect(mockNotFound).not.toHaveBeenCalled()

    mockFindUnique
      .mockResolvedValueOnce({ role: 'ADMIN' })
      .mockResolvedValueOnce({ role: 'ADMIN' })
      .mockRejectedValueOnce(new Error('DB connection lost'))

    await expect(
      EditStudentPage({ params: Promise.resolve({ id: 's1' }) })
    ).rejects.toThrow('DB connection lost')
    expect(mockNotFound).not.toHaveBeenCalled()
  })

  it('calls notFound when student does not exist and preserves zero GPA/credits on edit page', async () => {
    mockFindUnique
      .mockResolvedValueOnce({ role: 'ADMIN' })
      .mockResolvedValueOnce({ role: 'ADMIN' })
      .mockResolvedValueOnce(null)

    await expect(
      StudentDetailPage({ params: Promise.resolve({ id: 'missing' }) })
    ).rejects.toThrow('NEXT_NOT_FOUND')

    mockFindUnique
      .mockResolvedValueOnce({ role: 'ADMIN' })
      .mockResolvedValueOnce({ role: 'ADMIN' })
      .mockResolvedValueOnce({
        id: 's0',
        role: 'STUDENT',
        email: 'zero@uni.edu',
        firstName: 'Zero',
        lastName: 'Case',
        studentProfile: {
          studentId: 'STU-0',
          sport: 'Track',
          team: null,
          gpa: 0,
          creditHours: 0,
          eligibilityStatus: 'PENDING',
          academicStanding: null,
          enrollmentStatus: 'FULL_TIME',
          major: null,
          minor: null,
          advisor: null,
          expectedGradDate: null,
          complianceRecords: [],
          alerts: [],
          performanceMetrics: [],
        },
      })

    const editTree = await EditStudentPage({ params: Promise.resolve({ id: 's0' }) })
    const serialized = JSON.stringify(editTree)
    expect(serialized).toContain('"gpa":0')
    expect(serialized).toContain('"creditHours":0')
  })

  it('guards NEXT_REDIRECT in DeleteStudentButton and uses integer creditHours & controlled defaults in StudentForm', () => {
    const deleteSrc = readFileSync(
      resolve(__dirname, '../components/students/DeleteStudentButton.tsx'),
      'utf8'
    )
    expect(deleteSrc).toContain('NEXT_REDIRECT')
    expect(deleteSrc).not.toContain('useRouter')

    const formSrc = readFileSync(
      resolve(__dirname, '../components/students/StudentForm.tsx'),
      'utf8'
    )
    expect(formSrc).toContain('parseInt')
    expect(formSrc).toContain('step="1"')
    expect(formSrc).toContain("formData.firstName ?? ''")
    expect(formSrc).toContain("formData.eligibilityStatus ?? 'PENDING'")
    expect(formSrc).toContain("formData.enrollmentStatus ?? 'FULL_TIME'")
  })
})
