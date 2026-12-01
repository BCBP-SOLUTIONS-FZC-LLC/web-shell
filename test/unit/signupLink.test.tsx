// The sign-in page's "Start a free trial" link: the URL is the runtime flag `signup.url`, validated by the
// infrastructure helper; the component only renders what it is given.
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createTestPlatform } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'
import { describe, expect, it, vi } from 'vitest'
import { safeSignupUrl, signupUrlFromFlags } from '../../src/infrastructure/auth/signupUrl'
import { SignupLink, SignupPanel } from '../../src/presentation/components/PageLinks'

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
    const { container } = render(<SignupLink href={undefined} onOpen={() => undefined} className="l" />)
    expect(container).toBeEmptyDOMElement()
  })
  it('a plain click swaps the panel (no navigation); a modified click keeps the link working', async () => {
    const onOpen = vi.fn()
    render(<SignupLink href="https://signup.example.com/" onOpen={onOpen} className="l" />)
    expect(screen.getByText(/New to BCBP Solutions\?/)).toBeInTheDocument()
    const a = screen.getByRole('link', { name: 'Start a free trial' })
    expect(a).toHaveAttribute('href', 'https://signup.example.com/')
    await userEvent.setup().click(a)
    expect(onOpen).toHaveBeenCalledTimes(1)
    for (const mod of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { button: 1 }]) fireEvent.click(a, mod)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })
})

describe('SignupPanel', () => {
  it('frames the sign-up page with a sandbox and a way back under it', async () => {
    const onBack = vi.fn()
    render(<SignupPanel href="https://signup.example.com/" onBack={onBack} />)
    const frame = screen.getByTitle('Start a free trial')
    expect(frame).toHaveAttribute('src', 'https://signup.example.com/')
    const sandbox = frame.getAttribute('sandbox')!.split(' ')
    expect(sandbox).toEqual(expect.arrayContaining(['allow-scripts', 'allow-same-origin', 'allow-forms', 'allow-popups', 'allow-top-navigation-by-user-activation']))
    expect(sandbox).not.toContain('allow-top-navigation')
    const back = screen.getByRole('button', { name: 'Back to login' })
    expect(screen.getByText(/Already have an account\?/)).toBeInTheDocument()
    await userEvent.setup().click(back)
    expect(onBack).toHaveBeenCalled()
  })
})
