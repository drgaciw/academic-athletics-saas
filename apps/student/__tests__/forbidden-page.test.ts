import ForbiddenPage from '../app/forbidden/page'

jest.mock('next/link', () => ({
  __esModule: true,
  default: 'Link',
}))

describe('Student ForbiddenPage', () => {
  it('renders navigation links back to sign-in and portal home', () => {
    const tree = ForbiddenPage()
    const serialized = JSON.stringify(tree)
    expect(serialized).toContain('Access denied')
    expect(serialized).toContain('"href":"/sign-in"')
    expect(serialized).toContain('"href":"/"')
  })
})
