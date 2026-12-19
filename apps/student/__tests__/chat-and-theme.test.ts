import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('Student chat visibility and Tailwind v4 @theme tokens', () => {
  it('opens /student/chat immediately with embedded mode so disclaimer is visible on load', () => {
    const widget = readFileSync(resolve(__dirname, '../../../packages/ui/components/chat/chat-widget.tsx'), 'utf8')
    const page = readFileSync(resolve(__dirname, '../app/chat/page.tsx'), 'utf8')
    expect(widget).toContain('defaultOpen')
    expect(widget).toContain('embedded')
    expect(widget).not.toContain('md:bottom-center')
    expect(page).toContain('defaultOpen')
    expect(page).toContain('embedded')
  })

  it.each([
    '../../../apps/main/app/globals.css',
    '../../../apps/student/app/globals.css',
    '../../../apps/admin/app/globals.css',
  ])('maps @aah/ui brand, semantic, and NCAA status colors and correct @source in %s', (relPath) => {
    const css = readFileSync(resolve(__dirname, relPath), 'utf8')
    expect(css).toContain('@source "../../../packages/ui/**/*.{js,ts,jsx,tsx,mdx}";')
    for (const token of [
      '--color-brand-primary:',
      '--color-success:',
      '--color-warning:',
      '--color-info:',
      '--color-status-eligible:',
      '--color-status-at-risk:',
      '--color-status-ineligible:',
      '--color-status-pending-review:',
    ]) {
      expect(css).toContain(token)
    }
  })
})
