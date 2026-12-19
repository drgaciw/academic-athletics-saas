import React from 'react'
import { SignIn } from '@clerk/nextjs'
import SignInPage from '../app/sign-in/[[...sign-in]]/page'
import SignUpPage from '../app/sign-up/[[...sign-up]]/page'
import { SignUp } from '@clerk/nextjs'

jest.mock('@clerk/nextjs', () => ({
  SignIn: jest.fn(() => null),
  SignUp: jest.fn(() => null),
}))

describe('Admin auth pages under /admin basePath', () => {
  it('passes routing="path" and path="/admin/sign-in" to Clerk SignIn', () => {
    const tree = SignInPage()
    const clerkEl = tree.props.children
    expect(clerkEl.type).toBe(SignIn)
    expect(clerkEl.props.routing).toBe('path')
    expect(clerkEl.props.path).toBe('/admin/sign-in')
  })

  it('passes routing="path" and path="/admin/sign-up" to Clerk SignUp', () => {
    const tree = SignUpPage()
    const clerkEl = tree.props.children
    expect(clerkEl.type).toBe(SignUp)
    expect(clerkEl.props.routing).toBe('path')
    expect(clerkEl.props.path).toBe('/admin/sign-up')
  })
})
