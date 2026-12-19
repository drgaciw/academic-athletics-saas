import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const mockUsePathname = jest.fn()

jest.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: 'Link',
}))

jest.mock('@clerk/nextjs', () => ({
  UserButton: 'MockUserButton',
  SignUp: 'MockSignUp',
}))

jest.mock('@aah/database', () => ({
  prisma: {},
}))

import { StudentNav } from '../components/student-nav'
import StudentLoading from '../app/loading'
import StudentError from '../app/error'
import StudentNotFound from '../app/not-found'
import { getDashboardMetrics } from '../lib/student-data'

describe('Student Round 5 nav, boundaries, sign-up, and metrics', () => {
  beforeEach(() => jest.clearAllMocks())

  it('renders StudentNav with Dashboard, Schedule, Resources, AI Assistant, and UserButton', () => {
    mockUsePathname.mockReturnValue('/dashboard')
    const serialized = JSON.stringify(StudentNav())
    expect(serialized).toContain('"/dashboard"')
    expect(serialized).toContain('"/schedule"')
    expect(serialized).toContain('"/resources"')
    expect(serialized).toContain('"/chat"')
    expect(serialized).toContain('MockUserButton')
  })

  it.each(['/sign-in', '/sign-up', '/forbidden'])('hides StudentNav on %s', (path) => {
    mockUsePathname.mockReturnValue(path)
    expect(StudentNav()).toBeNull()
  })

  it('provides sign-up page and loading/error/not-found boundaries', () => {
    expect(existsSync(resolve(__dirname, '../app/sign-up/[[...sign-up]]/page.tsx'))).toBe(true)
    expect(JSON.stringify(StudentLoading())).toMatch(/loading/i)
    expect(JSON.stringify(StudentError({ error: new Error('boom'), reset: jest.fn() }))).toMatch(
      /something went wrong/i
    )
    expect(JSON.stringify(StudentNotFound())).toContain('"/dashboard"')
  })

  it('uses <a href="/"> (not basePath-prefixed Link) on /student/forbidden to avoid redirect loop', () => {
    const src = readFileSync(resolve(__dirname, '../app/forbidden/page.tsx'), 'utf8')
    expect(src).toContain('<a')
    expect(src).toContain('href="/"')
    expect(src).not.toMatch(/<Link\s+href="\/"/)
  })

  it('prefers latestCompliance.progressPercent and studentProfile.creditHours in getDashboardMetrics', () => {
    const metrics = getDashboardMetrics({
      gpa: 3.4,
      creditHours: 64,
      eligibilityStatus: 'ELIGIBLE',
      complianceRecords: [
        {
          cumulativeGpa: 3.45,
          creditHours: 15,
          progressPercent: 53.3,
          isEligible: true,
          reviewedAt: null,
          notes: null,
        },
      ],
    } as never)
    expect(metrics.creditsEarned).toBe(64)
    expect(metrics.degreeProgress).toBe(53.3)
  })
})
