import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('Main app landing page and icons', () => {
  it('avoids dead # social links and uses current copyright year in footer', () => {
    const source = readFileSync(resolve(__dirname, '../page.tsx'), 'utf8')
    expect(source).not.toContain('href="#"')
    expect(source).not.toContain('© 2025')
    expect(source).toContain('© 2026')
  })

  it('provides an App Router icon.svg in main, student, and admin apps to avoid favicon 404s', () => {
    expect(existsSync(resolve(__dirname, '../icon.svg'))).toBe(true)
    expect(existsSync(resolve(__dirname, '../../../student/app/icon.svg'))).toBe(true)
    expect(existsSync(resolve(__dirname, '../../../admin/app/icon.svg'))).toBe(true)
  })
})
