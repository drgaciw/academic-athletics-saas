import { SignIn } from '@clerk/nextjs'
import SignInPage from '../app/sign-in/[[...sign-in]]/page'

jest.mock('@clerk/nextjs', () => ({
  SignIn: jest.fn(() => null),
}))

describe('Student auth pages under /student basePath', () => {
  it('passes routing="path" and path="/student/sign-in" to Clerk SignIn', () => {
    const tree = SignInPage()
    const clerkEl = tree.props.children
    expect(clerkEl.type).toBe(SignIn)
    expect(clerkEl.props.routing).toBe('path')
    expect(clerkEl.props.path).toBe('/student/sign-in')
  })
})
