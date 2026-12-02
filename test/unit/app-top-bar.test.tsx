import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppTopBar } from '../../src/presentation/widgets/AppTopBar'

const account = { id: 'me', to: '/me', href: '/t/acme/me', label: 'My account', current: false }
const props = () => ({ onToggleSidebar: vi.fn(), user: { name: 'Ada Lovelace', email: 'ada@acme.com' }, account, onNavigate: vi.fn(), onSignOut: vi.fn() })

afterEach(() => {
  delete document.documentElement.dataset.theme
  delete document.documentElement.dataset.palette
})

describe('AppTopBar', () => {
  it('shows nothing before the user is known', () => {
    const { container } = render(<AppTopBar {...props()} user={undefined} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('opens the user menu, follows My account inside the shell, and signs out', () => {
    const p = props()
    render(<AppTopBar {...p} />)
    const button = screen.getByRole('button', { name: 'Ada Lovelace' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('link', { name: 'My account' }))
    expect(p.onNavigate).toHaveBeenCalledWith('/me')
    expect(screen.queryByRole('link', { name: 'My account' })).toBeNull()
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(p.onSignOut).toHaveBeenCalledOnce()
  })

  it('leaves a new-tab click to the browser', () => {
    const p = props()
    render(<AppTopBar {...p} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    fireEvent.click(screen.getByRole('link', { name: 'My account' }), { ctrlKey: true })
    expect(p.onNavigate).not.toHaveBeenCalled()
  })

  it('has no My account without mfe-me, and uses the email when the user has no name', () => {
    render(<AppTopBar {...props()} account={undefined} user={{ email: 'ada@acme.com' }} />)
    fireEvent.click(screen.getByRole('button', { name: /ada@acme.com/ }))
    expect(screen.queryByRole('link', { name: 'My account' })).toBeNull()
  })

  it('picks the theme mode from a dropdown: Theme 1 to 5; remotes read html[data-theme] (Themes 3 and 4 are dark)', () => {
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    const mode = screen.getByRole('combobox', { name: 'Theme mode' })
    expect(mode).toHaveValue('theme-1')
    expect([...(mode as HTMLSelectElement).options].map((o) => o.text)).toEqual(['Theme 1', 'Theme 2', 'Theme 3', 'Theme 4', 'Theme 5'])
    fireEvent.change(mode, { target: { value: 'theme-2' } })
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.palette).toBe('theme-2')
    fireEvent.change(mode, { target: { value: 'theme-3' } })
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.palette).toBe('theme-3')
    expect(mode).toHaveValue('theme-3')
    fireEvent.change(mode, { target: { value: 'theme-1' } })
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.palette).toBeUndefined()
  })

  it('Theme 5 is light for the remotes, with its own palette, and opens selected when the page has it', () => {
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    const mode = screen.getByRole('combobox', { name: 'Theme mode' })
    fireEvent.change(mode, { target: { value: 'theme-5' } })
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.palette).toBe('theme-5')
    cleanup()
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    expect(screen.getByRole('combobox', { name: 'Theme mode' })).toHaveValue('theme-5')
  })

  it('Theme 4 is dark for the remotes, with its own palette', () => {
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    const mode = screen.getByRole('combobox', { name: 'Theme mode' })
    fireEvent.change(mode, { target: { value: 'theme-4' } })
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.palette).toBe('theme-4')
    expect(mode).toHaveValue('theme-4')
  })

  it('opens on Theme 4 when the page already has it', () => {
    document.documentElement.dataset.theme = 'dark'
    document.documentElement.dataset.palette = 'theme-4'
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    expect(screen.getByRole('combobox', { name: 'Theme mode' })).toHaveValue('theme-4')
  })

  it('opens on Theme 3 when the page already has it', () => {
    document.documentElement.dataset.theme = 'dark'
    document.documentElement.dataset.palette = 'theme-3'
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    expect(screen.getByRole('combobox', { name: 'Theme mode' })).toHaveValue('theme-3')
  })

  it('opens on Theme 2 when the page already has it', () => {
    document.documentElement.dataset.theme = 'light'
    document.documentElement.dataset.palette = 'theme-2'
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    expect(screen.getByRole('combobox', { name: 'Theme mode' })).toHaveValue('theme-2')
  })

  it('closes on Escape and on a press outside', () => {
    render(<AppTopBar {...props()} />)
    const button = screen.getByRole('button', { name: 'Ada Lovelace' })
    fireEvent.click(button)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)
    fireEvent.keyDown(document, { key: 'a' })
    expect(button).toHaveAttribute('aria-expanded', 'true')
    fireEvent.pointerDown(document.body)
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it("shows only the avatar in the bar, and the user's name and email, with Settings, in its menu", () => {
    const settings = { id: 'admin.settings', to: '/admin/settings', href: '/t/acme/admin/settings', label: 'Settings', current: false }
    const p = props()
    render(<AppTopBar {...p} settings={settings} user={{ name: 'Balaji Selvarangam', email: 'balaji@acme.com' }} />)
    const button = screen.getByRole('button', { name: 'Balaji Selvarangam' })
    expect(button).toHaveTextContent('BS')
    expect(screen.queryByText('Balaji Selvarangam')).toBeNull() // no name beside the avatar
    fireEvent.click(button)
    expect(screen.getByText('Balaji Selvarangam')).toBeInTheDocument()
    expect(screen.getByText('balaji@acme.com')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }))
    expect(p.onNavigate).toHaveBeenCalledWith('/admin/settings')
  })

  it('has no Settings link without one, and no email line for a user known only by email', () => {
    render(<AppTopBar {...props()} user={{ email: 'ada@acme.com' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'ada@acme.com' }))
    expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull()
    expect(screen.getAllByText('ada@acme.com')).toHaveLength(1)
  })

  it('opens the notifications bell with its empty state, one popover at a time', () => {
    render(<AppTopBar {...props()} />)
    const bell = screen.getByRole('button', { name: 'Notifications' })
    fireEvent.click(bell)
    expect(screen.getByText('You are all caught up.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    expect(screen.queryByText('You are all caught up.')).toBeNull()
    expect(bell).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(bell)
    fireEvent.click(bell)
    expect(bell).toHaveAttribute('aria-expanded', 'false')
  })

  it('keeps a one-word name as it is, and a menu button toggles the sidebar', () => {
    const p = props()
    render(<AppTopBar {...p} user={{ name: 'Ada' }} />)
    expect(screen.getByRole('button', { name: 'Ada' })).toHaveTextContent('A')
    fireEvent.click(screen.getByRole('button', { name: 'Toggle sidebar' }))
    expect(p.onToggleSidebar).toHaveBeenCalledOnce()
  })
})
