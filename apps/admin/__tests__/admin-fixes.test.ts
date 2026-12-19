import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('apps/admin routing, queries, and student action fixes', () => {
  it('redirects apps/admin/app/page.tsx to /dashboard (not double-prefixed /admin/dashboard)', () => {
    const src = readFileSync(resolve(__dirname, '../app/page.tsx'), 'utf8')
    expect(src).toContain("redirect('/dashboard')")
    expect(src).not.toContain("redirect('/admin/dashboard')")
  })

  it('queries uppercase SCHEDULED and COMPLETED statuses in programs/page.tsx', () => {
    const src = readFileSync(resolve(__dirname, '../app/programs/page.tsx'), 'utf8')
    expect(src).toContain("'SCHEDULED'")
    expect(src).toContain("'COMPLETED'")
    expect(src).not.toContain("'scheduled'")
    expect(src).not.toContain("'completed'")
  })

  it('classifies each student once from latest compliance record and removes dead /admin/reports link in dashboard/page.tsx', () => {
    const src = readFileSync(resolve(__dirname, '../app/dashboard/page.tsx'), 'utf8')
    expect(src).toContain('classifyStudentCompliance')
    expect(src).toContain("orderBy: { createdAt: 'desc' }")
    expect(src).not.toContain('/admin/reports')
    expect(src).not.toContain('setMonth(new Date().getMonth() - 1)')
  })

  it('enforces role STUDENT on updateStudent/deleteStudent and escapes CSV formulas in students/actions/index.ts', () => {
    const src = readFileSync(resolve(__dirname, '../app/students/actions/index.ts'), 'utf8')
    expect(src).toContain("role: 'STUDENT'")
    expect(src).toContain('escapeCsvCell')
    expect(src).not.toContain('const studentProfile = data.studentId ?')
  })
})
