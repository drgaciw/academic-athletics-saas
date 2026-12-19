import { readFileSync } from 'node:fs'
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
}))

import { AdminNav } from '../components/admin-nav'
import Loading from '../app/loading'
import ErrorPage from '../app/error'
import NotFound from '../app/not-found'

describe('Admin package dependencies and shared chrome', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('declares date-fns, sonner, and zod in apps/admin/package.json dependencies', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(__dirname, '../package.json'), 'utf8')
    ) as { dependencies: Record<string, string> }

    expect(pkg.dependencies['date-fns']).toBeDefined()
    expect(pkg.dependencies['sonner']).toBeDefined()
    expect(pkg.dependencies['zod']).toBeDefined()
  })

  it('renders AdminNav with Dashboard, Students, Programs, AI Evals, and UserButton', () => {
    mockUsePathname.mockReturnValue('/dashboard')
    const tree = AdminNav()
    const serialized = JSON.stringify(tree)

    expect(tree).not.toBeNull()
    expect(serialized).toContain('"href":"/dashboard"')
    expect(serialized).toContain('"href":"/students"')
    expect(serialized).toContain('"href":"/programs"')
    expect(serialized).toContain('"href":"/admin/evals"')
    expect(serialized).toContain('AI Evals')
    expect(serialized).toContain('MockUserButton')
  })

  it.each(['/sign-in', '/sign-in/factor-one', '/sign-up', '/forbidden'])(
    'hides AdminNav on %s',
    (pathname) => {
      mockUsePathname.mockReturnValue(pathname)
      expect(AdminNav()).toBeNull()
    }
  )

  it('mounts AdminNav in apps/admin/app/layout.tsx', () => {
    const layout = readFileSync(resolve(__dirname, '../app/layout.tsx'), 'utf8')
    expect(layout).toContain('AdminNav')
  })

  it('renders loading, error, and not-found route boundaries', () => {
    const loadingTree = JSON.stringify(Loading())
    expect(loadingTree).toMatch(/loading/i)

    const reset = jest.fn()
    const errorTree = ErrorPage({ error: new Error('Database timeout'), reset })
    expect(JSON.stringify(errorTree)).toMatch(/something went wrong/i)

    const notFoundTree = JSON.stringify(NotFound())
    expect(notFoundTree).toContain('"/dashboard"')
  })
})
