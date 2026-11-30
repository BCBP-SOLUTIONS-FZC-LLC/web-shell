// The sign-in page's "Start a free trial" link: the URL is the runtime flag `signup.url`, validated by the
// infrastructure helper; the component only renders what it is given.
import { render, screen } from '@testing-library/react'
import { createTestPlatform } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'
import { describe, expect, it } from 'vitest'
import { safeSignupUrl, signupUrlFromFlags } from '../../src/infrastructure/auth/signupUrl'
import { SignupLink } from '../../src/presentation/components/PageLinks'

describe('safeSignupUrl', () => {
  it('accepts https, and http only on localhost', () => {
    expect(safeSignupUrl('https://signup.example.com/')).toBe('https://signup.example.com/')
    expect(safeSignupUrl('http://localhost:5008/')).toBe('http://localhost:5008/')
    expect(safeSignupUrl('http://127.0.0.1:5008/')).toBe('http://127.0.0.1:5008/')
  })
  it('refuses everything else', () => {
    for (const bad of ['', 'not a url', 'http://signup.example.com/', 'javascript:alert(1)', 'https://user:pw@signup.example.com/', 'ftp://x.test/']) expect(safeSignupUrl(bad)).toBeUndefined()
  })
})

describe('signupUrlFromFlags', () => {
  it('reads the runtime flag at call time and validates it', () => {
    createTestPlatform({ flags: { 'signup.url': 'https://signup.example.com/' } })
    expect(signupUrlFromFlags()).toBe('https://signup.example.com/')
    createTestPlatform({ flags: { 'signup.url': 'javascript:alert(1)' } })
    expect(signupUrlFromFlags()).toBeUndefined()
    createTestPlatform({ flags: {} })
    expect(signupUrlFromFlags()).toBeUndefined()
  })
})

describe('SignupLink', () => {
  it('renders nothing without a URL', () => {
    const { container } = render(<SignupLink href={undefined} className="l" />)
    expect(container).toBeEmptyDOMElement()
  })
  it('renders the prompt and the link, in the same tab', () => {
    render(<SignupLink href="https://signup.example.com/" className="l" />)
    expect(screen.getByText(/New to BCBP Solutions\?/)).toBeInTheDocument()
    const a = screen.getByRole('link', { name: 'Start a free trial' })
    expect(a).toHaveAttribute('href', 'https://signup.example.com/')
    expect(a).not.toHaveAttribute('target')
  })
})
