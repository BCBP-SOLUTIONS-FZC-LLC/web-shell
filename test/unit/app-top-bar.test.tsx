import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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

  it('shows the unread count on the bell, 99+ above 99, and nothing at 0 or unknown', () => {
    const { rerender } = render(<AppTopBar {...props()} unread={7} />)
    const bell = screen.getByRole('button', { name: /Notifications/ })
    expect(bell).toHaveTextContent('7')
    expect(bell).toHaveTextContent('7 unread')
    rerender(<AppTopBar {...props()} unread={120} />)
    expect(screen.getByRole('button', { name: /Notifications/ })).toHaveTextContent('99+')
    rerender(<AppTopBar {...props()} unread={0} />)
    expect(screen.getByRole('button', { name: /Notifications/ })).not.toHaveTextContent('unread')
    rerender(<AppTopBar {...props()} />)
    expect(screen.getByRole('button', { name: /Notifications/ })).not.toHaveTextContent('unread')
  })

  it('offers Web Push in the bell only when given, turns it on and off, and says when it is blocked', async () => {
    let state: 'off' | 'on' | 'blocked' | 'unsupported' = 'off'
    const push = { state: () => state, enable: vi.fn(async () => void (state = 'on')), disable: vi.fn(async () => void (state = 'off')) }
    render(<AppTopBar {...props()} push={push} />)
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on push notifications' }))
    expect(push.enable).toHaveBeenCalledOnce()
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off push notifications' }))
    expect(push.disable).toHaveBeenCalledOnce()
    await screen.findByRole('button', { name: 'Turn on push notifications' })
  })

  it('shows a failed push change, a blocked note, and no push control when unsupported or not given', async () => {
    const failing = { state: () => 'off' as const, enable: vi.fn(async () => Promise.reject(new Error('x'))), disable: vi.fn() }
    const { unmount } = render(<AppTopBar {...props()} push={failing} />)
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Turn on push notifications' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not change push notifications')
    unmount()
    const blocked = render(<AppTopBar {...props()} push={{ state: () => 'blocked', enable: vi.fn(), disable: vi.fn() }} />)
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }))
    expect(screen.getByText(/blocked in this browser/)).toBeInTheDocument()
    blocked.unmount()
    const none = render(<AppTopBar {...props()} push={{ state: () => 'unsupported', enable: vi.fn(), disable: vi.fn() }} />)
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }))
    expect(screen.queryByText(/push notifications/i)).toBeNull()
    none.unmount()
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }))
    expect(screen.queryByText(/push notifications/i)).toBeNull()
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

  it('picks the theme mode from a group of buttons: Theme 1 to 5; remotes read html[data-theme] (Themes 3 and 4 are dark)', () => {
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    const modes = screen.getByRole('radiogroup', { name: 'Theme mode' })
    expect(screen.getByRole('radio', { name: 'Theme 1' })).toBeChecked()
    expect(within(modes).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Theme 1', 'Theme 2', 'Theme 3', 'Theme 4', 'Theme 5'])
    fireEvent.click(screen.getByRole('radio', { name: 'Theme 2' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.palette).toBe('theme-2')
    fireEvent.click(screen.getByRole('radio', { name: 'Theme 3' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.palette).toBe('theme-3')
    expect(screen.getByRole('radio', { name: 'Theme 3' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'Theme 1' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.palette).toBeUndefined()
  })

  it('Theme 5 is light for the remotes, with its own palette, and opens selected when the page has it', () => {
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Theme 5' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.palette).toBe('theme-5')
    cleanup()
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    expect(screen.getByRole('radio', { name: 'Theme 5' })).toBeChecked()
  })

  it('Theme 4 is dark for the remotes, with its own palette', () => {
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Theme 4' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.palette).toBe('theme-4')
    expect(screen.getByRole('radio', { name: 'Theme 4' })).toBeChecked()
  })

  it('opens on Theme 4 when the page already has it', () => {
    document.documentElement.dataset.theme = 'dark'
    document.documentElement.dataset.palette = 'theme-4'
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    expect(screen.getByRole('radio', { name: 'Theme 4' })).toBeChecked()
  })

  it('opens on Theme 3 when the page already has it', () => {
    document.documentElement.dataset.theme = 'dark'
    document.documentElement.dataset.palette = 'theme-3'
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    expect(screen.getByRole('radio', { name: 'Theme 3' })).toBeChecked()
  })

  it('opens on Theme 2 when the page already has it', () => {
    document.documentElement.dataset.theme = 'light'
    document.documentElement.dataset.palette = 'theme-2'
    render(<AppTopBar {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    expect(screen.getByRole('radio', { name: 'Theme 2' })).toBeChecked()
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

  it('lists the AI updates in the bell, newest first, and opens one through the router without leaving the page', () => {
    const onNavigate = vi.fn()
    const updates = [
      { id: 'u1', text: 'Deliverable generated — Supported; 0 gaps, 0 failed', to: '/drafting/tenders/t/generations/g', href: '/t/acme/drafting/tenders/t/generations/g' },
      { id: 'u2', text: 'Generation paused: token quota used up', to: '/drafting', href: '/t/acme/drafting' },
    ]
    render(<AppTopBar {...props()} onNavigate={onNavigate} updates={updates} />)
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }))
    expect(screen.getByText('AI updates')).toBeInTheDocument()
    const links = within(screen.getByRole('list')).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(updates.map((u) => u.text))
    expect(links[0]).toHaveAttribute('href', '/t/acme/drafting/tenders/t/generations/g')
    fireEvent.click(links[0]!)
    expect(onNavigate).toHaveBeenCalledWith('/drafting/tenders/t/generations/g')
    // the popover closed
    expect(screen.queryByText('AI updates')).not.toBeInTheDocument()
  })

  it('leaves a modified click (new tab) to the browser, and draws no AI section when there are no updates', () => {
    const onNavigate = vi.fn()
    const updates = [{ id: 'u1', text: 'Generation paused: token quota used up', to: '/drafting', href: '/t/acme/drafting' }]
    const { rerender } = render(<AppTopBar {...props()} onNavigate={onNavigate} updates={updates} />)
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }))
    fireEvent.click(screen.getByRole('link', { name: updates[0]!.text }), { ctrlKey: true })
    expect(onNavigate).not.toHaveBeenCalled()
    rerender(<AppTopBar {...props()} onNavigate={onNavigate} updates={[]} />)
    expect(screen.queryByText('AI updates')).not.toBeInTheDocument()
    rerender(<AppTopBar {...props()} onNavigate={onNavigate} />)
    expect(screen.queryByText('AI updates')).not.toBeInTheDocument()
  })
})
