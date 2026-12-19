import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('apps/main Admin RBAC, sidebar links, and eval API auth', () => {
  it('makes apps/main/app/admin/layout.tsx a Server Component with auth() and Prisma role check', () => {
    const src = readFileSync(resolve(__dirname, '../layout.tsx'), 'utf8')
    expect(src).not.toMatch(/^['"]use client['"]/m)
    expect(src).toContain('auth()')
    expect(src).toContain('prisma.user.findUnique')
    expect(src).toContain('AdminShell')
  })

  it('removes mock /admin/students shadowing files so rewrites reach apps/admin', () => {
    expect(existsSync(resolve(__dirname, '../students/page.tsx'))).toBe(false)
    expect(existsSync(resolve(__dirname, '../students/[id]/page.tsx'))).toBe(false)
  })

  it('queries real Prisma models on /admin dashboard and /admin/coaches with no hardcoded mocks', () => {
    const dashboardSrc = readFileSync(resolve(__dirname, '../page.tsx'), 'utf8')
    expect(dashboardSrc).toContain('prisma.studentProfile')
    expect(dashboardSrc).toContain('prisma.complianceRecord')
    expect(dashboardSrc).toContain('prisma.alert')
    expect(dashboardSrc).toContain('prisma.coachProfile')
    expect(dashboardSrc).not.toContain('value={247}')

    const coachesSrc = readFileSync(resolve(__dirname, '../coaches/page.tsx'), 'utf8')
    expect(coachesSrc).not.toMatch(/^['"]use client['"]/m)
    expect(coachesSrc).toContain('prisma.user.findMany')
    expect(coachesSrc).not.toContain('mockCoaches')
    expect(coachesSrc).not.toContain('console.log')
  })

  it('removes dead sidebar links, nested <main>, h-screen, and uses <a> for cross-zone admin links in AdminShell', () => {
    const src = readFileSync(resolve(__dirname, '../admin-shell.tsx'), 'utf8')
    expect(src).not.toContain("'/admin/alerts'")
    expect(src).not.toContain("'/admin/reports'")
    expect(src).not.toContain("'/admin/settings'")
    expect(src).not.toContain("'/admin/transfer-workflow'")
    expect(src).not.toContain('notificationCount={3}')
    expect(src).not.toContain('<main')
    expect(src).not.toContain('h-screen')
    expect(src).toContain('min-h-[calc(100vh-4rem)]')
    expect(src).toContain('aria-current=')
    expect(src).toContain('/admin/students')
    expect(src).toContain('/admin/dashboard')
    expect(src).toContain('<a ')
  })

  it('provides admin loading, error, and not-found boundaries', () => {
    expect(existsSync(resolve(__dirname, '../loading.tsx'))).toBe(true)
    expect(existsSync(resolve(__dirname, '../error.tsx'))).toBe(true)
    expect(existsSync(resolve(__dirname, '../not-found.tsx'))).toBe(true)
  })

  it('fixes evals UI formatting, CSV escaping, ReactDiffViewer guard, and in-progress/cost calculations', () => {
    const baselinesSrc = readFileSync(resolve(__dirname, '../evals/baselines/page.tsx'), 'utf8')
    expect(baselinesSrc).toContain('formatPercent(')
    expect(baselinesSrc).not.toContain('baseline.accuracy.toFixed(1)%')
    expect(baselinesSrc).not.toContain('run.accuracy.toFixed(1)%')

    const evalsSrc = readFileSync(resolve(__dirname, '../evals/page.tsx'), 'utf8')
    expect(evalsSrc).toContain("run.status === 'pending' || run.status === 'running'")
    expect(evalsSrc).toContain('toPercent(')

    const detailSrc = readFileSync(resolve(__dirname, '../evals/[runId]/page.tsx'), 'utf8')
    expect(detailSrc).toContain('formatPercent(')
    expect(detailSrc).toContain('escapeCsvCell')
    expect(detailSrc).toContain('?? null')
  })

  it.each([
    '../../api/evals/runs/route.ts',
    '../../api/evals/runs/[runId]/route.ts',
    '../../api/evals/trends/route.ts',
    '../../api/evals/datasets/route.ts',
    '../../api/evals/baselines/route.ts',
  ])('guards %s with requireEvalsAccess', (relPath) => {
    const src = readFileSync(resolve(__dirname, relPath), 'utf8')
    expect(src).toContain('requireEvalsAccess')
  })
})
