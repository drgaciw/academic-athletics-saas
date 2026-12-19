import React from 'react'
import ForbiddenPage from '../app/forbidden/page'

jest.mock('next/link', () => ({
  __esModule: true,
  default: 'Link',
}))

function findElements(
  node: React.ReactNode,
  predicate: (el: React.ReactElement) => boolean
): React.ReactElement[] {
  const results: React.ReactElement[] = []
  if (!node || typeof node !== 'object') return results
  if (Array.isArray(node)) {
    for (const child of node) {
      results.push(...findElements(child, predicate))
    }
    return results
  }
  const el = node as React.ReactElement<{ children?: React.ReactNode }>
  if (predicate(el)) {
    results.push(el)
  }
  if (el.props?.children) {
    results.push(...findElements(el.props.children, predicate))
  }
  return results
}

describe('Admin ForbiddenPage', () => {
  it('renders navigation links back to sign-in and portal home without basePath loop', () => {
    const tree = ForbiddenPage()
    const serialized = JSON.stringify(tree)
    expect(serialized).toContain('Access denied')
    expect(serialized).toContain('"href":"/sign-in"')
    expect(serialized).toContain('"href":"/"')

    // Return Home must be a native <a> tag so basePath "/admin" is NOT prepended
    const homeAnchors = findElements(
      tree,
      (el) => el.type === 'a' && (el.props as { href?: string }).href === '/'
    )
    expect(homeAnchors).toHaveLength(1)

    // Back to Sign In remains a Next.js Link under /admin
    const signInLinks = findElements(
      tree,
      (el) => el.type === 'Link' && (el.props as { href?: string }).href === '/sign-in'
    )
    expect(signInLinks).toHaveLength(1)
  })
})
