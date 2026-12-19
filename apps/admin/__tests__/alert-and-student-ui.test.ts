import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getAlertSeverityStyle, isAlertUnresolved } from '../lib/alert-display'

describe('Admin alert display and layout/config invariants', () => {
  it('styles CRITICAL alerts with destructive red classes instead of blue LOW fallback', () => {
    const critical = getAlertSeverityStyle('CRITICAL')
    expect(critical.container).toContain('red')
    expect(critical.badge).toContain('red')
    const low = getAlertSeverityStyle('LOW')
    expect(low.container).toContain('blue')
  })

  it('checks alert status (RESOLVED / DISMISSED) in addition to resolvedAt', () => {
    expect(isAlertUnresolved({ status: 'ACTIVE', resolvedAt: null })).toBe(true)
    expect(isAlertUnresolved({ status: 'RESOLVED', resolvedAt: null })).toBe(false)
    expect(isAlertUnresolved({ status: 'DISMISSED', resolvedAt: null })).toBe(false)
    expect(isAlertUnresolved({ status: 'ACTIVE', resolvedAt: new Date() })).toBe(false)
  })

  it('mounts ToastProvider in layout, removes double-prefix rewrite in next.config.js, and links Add Student', () => {
    const layout = readFileSync(resolve(__dirname, '../app/layout.tsx'), 'utf8')
    const config = readFileSync(resolve(__dirname, '../next.config.js'), 'utf8')
    const students = readFileSync(resolve(__dirname, '../app/students/page.tsx'), 'utf8')

    expect(layout).toContain('ToastProvider')
    expect(config).not.toContain('source: "/admin/:path*"')
    expect(students).toContain('/students/new')
  })
})
