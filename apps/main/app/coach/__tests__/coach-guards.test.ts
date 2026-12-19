import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('Coach and compliance route guards & UI invariants', () => {
  it('provides /coach index page redirecting to /coach/dashboard', () => {
    const pagePath = resolve(__dirname, '../page.tsx')
    expect(existsSync(pagePath)).toBe(true)
    const src = readFileSync(pagePath, 'utf8')
    expect(src).toContain('/coach/dashboard')
  })

  it('verifies COACH role via getCoachDashboardData before querying regulationChange and has no hardcoded mockData', () => {
    const pageSrc = readFileSync(resolve(__dirname, '../dashboard/page.tsx'), 'utf8')
    expect(pageSrc).toContain('getCoachDashboardData(userId)')
    expect(pageSrc.indexOf('getCoachDashboardData(userId)')).toBeLessThan(
      pageSrc.indexOf('prisma.regulationChange.findMany')
    )
    const clientSrc = readFileSync(resolve(__dirname, '../dashboard/coach-dashboard-client.tsx'), 'utf8')
    expect(clientSrc).not.toContain('mockData')
    expect(existsSync(resolve(__dirname, '../students/[studentId]/page.tsx'))).toBe(true)
  })

  it('guards /api/coach/[...path] and /api/compliance/[...path] with requireServiceRole', () => {
    const coachRoute = readFileSync(resolve(__dirname, '../../api/coach/[...path]/route.ts'), 'utf8')
    const complianceRoute = readFileSync(
      resolve(__dirname, '../../api/compliance/[...path]/route.ts'),
      'utf8'
    )
    expect(coachRoute).toContain('requireServiceRole')
    expect(complianceRoute).toContain('requireServiceRole')
  })

  it('normalizes eligibility status casing, URL-encodes studentId, and keeps /coach/updates link visible in CoachDashboardClient', () => {
    const src = readFileSync(resolve(__dirname, '../dashboard/coach-dashboard-client.tsx'), 'utf8')
    expect(src).toContain('encodeURIComponent(student.studentId)')
    expect(src).not.toContain('regulationDigest.length > 0 &&')
    expect(src).toContain('toLowerCase()')
    expect(src).toContain('asChild')
    expect(src).toContain('searchPlaceholder="Search athletes by name..."')
    expect(src).toContain('text-amber-700 dark:text-amber-400')
    expect(src).toContain('enableSorting: false')
    expect(src).toContain("sortUndefined: 'last'")
    expect(src).toContain('!data.hasProfile')
  })

  it('provides coach resilience boundaries and index redirect', () => {
    expect(existsSync(resolve(__dirname, '../loading.tsx'))).toBe(true)
    expect(existsSync(resolve(__dirname, '../error.tsx'))).toBe(true)
    expect(existsSync(resolve(__dirname, '../not-found.tsx'))).toBe(true)
    expect(existsSync(resolve(__dirname, '../students/page.tsx'))).toBe(true)
    expect(existsSync(resolve(__dirname, '../students/[studentId]/not-found.tsx'))).toBe(true)
    const studentsIndex = readFileSync(resolve(__dirname, '../students/page.tsx'), 'utf8')
    expect(studentsIndex).toContain('/coach/dashboard')
  })

  it('hardens student detail page and updates page UX', () => {
    const detailSrc = readFileSync(resolve(__dirname, '../students/[studentId]/page.tsx'), 'utf8')
    expect(detailSrc).toContain('try')
    expect(detailSrc).toContain('decodeURIComponent')
    expect(detailSrc).toContain('asChild')
    expect(detailSrc).toContain('mailto:')
    expect(detailSrc).toContain('progressReports')
    expect(detailSrc).toContain('interventionPlans')

    const updatesSrc = readFileSync(resolve(__dirname, '../updates/page.tsx'), 'utf8')
    expect(updatesSrc).toContain('asChild')
    expect(updatesSrc).toContain('searchParams')
    expect(updatesSrc).toContain('aria-label')
  })
})
