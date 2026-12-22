import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '../../src/shared/i18n/en.json'

const routeTemplate = vi.fn()
const boundaryProps = vi.fn()
let context: unknown = { roles: ['member'] }
const appUpdate = { available: false, reload: vi.fn() }
let readOnly = false
// The sidebar's SDK values (Frame in App.tsx).
const frame = {
  user: { sub: 'u-1', name: 'Ada Lovelace', email: 'ada@acme.com' } as { sub: string; name?: string; email?: string } | undefined,
  workspace: { realm: 'tenant-acme', trial: false, slug: 'acme' } as { realm: string; trial: boolean; slug?: string } | undefined,
  admin: false,
  workflows: true, // read:workflows
  on: true,
  perms: new Set<string>(),
  draftingRoutes: false,
  signOut: vi.fn(() => Promise.resolve()),
  switchWorkspace: vi.fn<(identifier: string) => Promise<void>>(() => Promise.resolve()),
}
const permissionAsked = vi.fn()
const remoteMounted = vi.fn()
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/react', async (original) => {
  const { useEffect } = await import('react')
  return {
  ...(await original<object>()), // the real useT, for the shell's text
  useRouteTemplate: (t: string) => routeTemplate(t),
  useSessionContext: () => context,
  useAppUpdate: () => appUpdate,
  useReadOnly: () => readOnly,
  useCurrentUser: () => frame.user,
  useWorkspace: () => frame.workspace,
  useSignOut: () => frame.signOut,
  useSwitchWorkspace: () => frame.switchWorkspace,
  useHasPermission: (action: string, resource: string) => {
    permissionAsked(`${action}:${resource}`)
    if (frame.perms.has(`${action}:${resource}`)) return true
    return action === 'read' && resource === 'workflows' ? frame.workflows : frame.admin
  },
  useFeatureFlag: (key: string, fallback: unknown) => (key === 'shell.frame' ? frame.on : key === 'shell.drafting.tenderRoutes' ? frame.draftingRoutes : fallback),
  RemoteBoundary: (p: { remote: string; module: string; fallback: unknown; props?: unknown }) => {
    boundaryProps(p.props)
    useEffect(() => remoteMounted(p.remote), [p.remote])
    return (
      <div data-testid="remote" data-remote={p.remote} data-module={p.module}>
        <div data-testid="fallback">{p.fallback as never}</div>
      </div>
    )
  },
  }
})

const { default: App, ACCOUNT_REMOTE, ADMIN_REMOTE, BILLING_REMOTE, DASHBOARD_REMOTE, DRAFTING_REMOTE, TENDERS_REMOTE, WORKFLOWS_REMOTE, sameSection, sectionOf } = await import('../../src/app/routes/App')
const { createStore } = await import('../../src/application/use-cases/loadSessionContext')
type AppNotices = import('../../src/app/routes/App').AppNotices
type RouterNavigate = import('../../src/app/routes/App').RouterNavigate

describe('App', () => {
  it('renders the dashboard remote under the workspace basename, with no props', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard/tickets')
    render(<App basename="/t/acme" />)
    const remote = screen.getByTestId('remote')
    expect(remote).toHaveAttribute('data-remote', DASHBOARD_REMOTE)
    expect(remote).toHaveAttribute('data-module', './App')
    expect(screen.getByTestId('fallback')).toHaveTextContent('Loading dashboard…')
    expect(routeTemplate).toHaveBeenCalledWith('/t/:slug/dashboard')
    // The dashboard remote reads the user and sign-out from the SDK (useCurrentUser, useSignOut).
    expect(boundaryProps).toHaveBeenLastCalledWith(undefined)
  })

  it('renders the tenders remote under /tenders/*, with no props', () => {
    window.history.replaceState({}, '', '/t/acme/tenders/T-1/documents')
    render(<App basename="/t/acme" />)
    const remote = screen.getByTestId('remote')
    expect(remote).toHaveAttribute('data-remote', TENDERS_REMOTE)
    expect(TENDERS_REMOTE).toBe('tenders') // mfe-tender's container name and manifest key
    expect(remote).toHaveAttribute('data-module', './App')
    expect(screen.getByTestId('fallback')).toHaveTextContent('Loading tenders…')
    expect(routeTemplate).toHaveBeenCalledWith('/t/:slug/tenders')
    // mfe-tender's userLabel and onLogout are optional and default to the SDK's useCurrentUser and useSignOut.
    expect(boundaryProps).toHaveBeenLastCalledWith(undefined)
    expect(window.location.pathname).toBe('/t/acme/tenders/T-1/documents')
  })

  it.each([
    ['drafting', DRAFTING_REMOTE, 'mfe-drafting', '/t/acme/drafting/sections/S-1', 'Loading drafting…'],
    ['workflows', WORKFLOWS_REMOTE, 'mfe-workflow-designer', '/t/acme/workflows/W-1/editor', 'Loading workflows…'],
  ])('renders the %s remote under /%s/*, with no props', (name, remote, repo, path, loading) => {
    window.history.replaceState({}, '', path)
    render(<App basename="/t/acme" />)
    const boundary = screen.getByTestId('remote')
    expect(boundary).toHaveAttribute('data-remote', remote)
    expect(remote, repo).toBe(name) // the remote's container name and manifest key
    expect(boundary).toHaveAttribute('data-module', './App')
    expect(screen.getByTestId('fallback')).toHaveTextContent(loading)
    expect(routeTemplate).toHaveBeenCalledWith(`/t/:slug/${name}`)
    // Each reads the user and sign-out from the SDK (its props are optional).
    expect(boundaryProps).toHaveBeenLastCalledWith(undefined)
    expect(window.location.pathname).toBe(path)
  })

  it('redirects any other path to the dashboard', () => {
    window.history.replaceState({}, '', '/t/acme/elsewhere')
    render(<App basename="/t/acme" />)
    expect(window.location.pathname).toBe('/t/acme/dashboard')
  })

  it('says when permissions could not be loaded, and offers a reload', () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    window.history.replaceState({}, '', '/t/acme/dashboard')
    context = undefined
    try {
      render(<App basename="/t/acme" />)
      expect(screen.getByRole('status')).toHaveTextContent("We couldn't load your permissions")
      fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
      expect(reload).toHaveBeenCalledOnce()
    } finally {
      context = { roles: ['member'] }
    }
  })

  it('shows no notice when the session context is loaded', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" />)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says the workspace is read-only while the SDK says so (spec §7.10), with no action', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    readOnly = true
    try {
      render(<App basename="/t/acme" />)
      expect(screen.getByRole('status')).toHaveTextContent('Workspace is read-only (subscription ended)')
      // The notice has no action of its own (the sidebar's buttons are elsewhere).
      expect(within(screen.getByRole('status').parentElement!).queryByRole('button')).toBeNull()
    } finally {
      readOnly = false
    }
  })

  it('stacks the read-only and missing-permissions notices instead of overlapping them', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    readOnly = true
    context = undefined
    try {
      render(<App basename="/t/acme" />)
      const notices = screen.getAllByRole('status')
      expect(notices.map((n) => n.textContent)).toEqual([
        'Workspace is read-only (subscription ended)',
        expect.stringContaining("We couldn't load your permissions"),
      ])
      expect(notices[0]!.parentElement).toBe(notices[1]!.parentElement)
      // In the page's flow after the remote, sticky at the bottom: never fixed over the remote's last controls.
      const stack = notices[0]!.parentElement!
      expect(stack).toHaveClass('sticky', 'bottom-0')
      expect(stack).not.toHaveClass('fixed')
      expect(stack.previousElementSibling!.compareDocumentPosition(stack) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(stack.previousElementSibling).toHaveClass('flex-1')
    } finally {
      readOnly = false
      context = { roles: ['member'] }
    }
  })

  it('publishes the bar height, the sidebar width and the notice stack height for remotes, and follows their size', () => {
    let observed: (() => void) | undefined
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: () => void) {
        observed = cb
      }
      observe() {}
      disconnect = disconnect
    })
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(288)
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const { unmount } = render(<App basename="/t/acme" />)
    const root = document.documentElement.style
    expect(root.getPropertyValue('--shell-notices-height')).toBe('40px')
    expect(root.getPropertyValue('--shell-header-height')).toBe('40px')
    // Beside the page (not fixed), the sidebar's width; a drawer over the page (fixed) takes no room.
    expect(root.getPropertyValue('--shell-sidebar-width')).toBe('288px')
    const position = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ position: 'fixed' } as CSSStyleDeclaration)
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(root.getPropertyValue('--shell-sidebar-width')).toBe('0px')
    position.mockRestore()
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(72)
    observed!()
    // The last observer made is the notice stack's (the frame's come first in the page).
    expect(root.getPropertyValue('--shell-notices-height')).toBe('72px')
    unmount()
    expect(disconnect).toHaveBeenCalledTimes(3)
    expect(root.getPropertyValue('--shell-notices-height')).toBe('')
    expect(root.getPropertyValue('--shell-header-height')).toBe('')
    expect(root.getPropertyValue('--shell-sidebar-width')).toBe('')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shows the workspace banners in the same bottom stack, and follows the store when they arrive', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const notices = createStore<AppNotices>({ banners: [] })
    render(<App basename="/t/acme" notices={notices} />)
    expect(screen.queryByRole('status')).toBeNull()
    act(() =>
      notices.set({
        banners: [{ kind: 'trial', days: 12 }, { kind: 'past-due' }, { kind: 'seats-full', seats: 25 }, { kind: 'ownerless' }],
      }),
    )
    expect(screen.getAllByRole('status').map((n) => n.textContent)).toEqual([
      '12 days left in your trial',
      en['app.banner.pastDue'],
      'All 25 seats are in use. New invitations will be refused until seats are added.',
      en['app.banner.ownerless'],
    ])
    expect(within(screen.getAllByRole('status')[0]!.parentElement!).queryByRole('button')).toBeNull()
  })

  describe('the banners lead into Plan & Billing (Commercial spec §4.6)', () => {
    const BILLING = new Set([BILLING_REMOTE])
    afterEach(() => {
      frame.perms.clear()
      readOnly = false
    })
    const renderWith = (banners: unknown[], remotes: ReadonlySet<string> = BILLING) => {
      window.history.replaceState({}, '', '/t/acme/dashboard')
      render(<App basename="/t/acme" remotes={remotes} notices={createStore<AppNotices>({ banners: banners as AppNotices['banners'] })} />)
    }
    const grant = (...p: string[]) => p.forEach((x) => frame.perms.add(x))
    /** The links in the notices only: the sidebar has its own. */
    const noticeLinks = () => screen.queryAllByRole('status').flatMap((n) => within(n).queryAllByRole('link'))

    it('an owner gets Upgrade on the trial, Update payment method when past due, Buy seats when full, Buy tokens and Upgrade at the quota', () => {
      grant('change:plan', 'manage:payment-method', 'manage:subscription')
      renderWith([{ kind: 'trial', days: 3 }, { kind: 'past-due' }, { kind: 'seats-full', seats: 5 }, { kind: 'quota', state: 'exceeded' }])
      const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href'))
      expect(hrefs).toEqual(expect.arrayContaining(['/t/acme/billing/upgrade', '/t/acme/billing/invoices#payment', '/t/acme/billing/seats?buy=1', '/t/acme/billing/add-ons', '/t/acme/billing']))
    })

    it('opens the page through the router, in the same page, and remounts a remote the user is already in', () => {
      grant('manage:subscription')
      window.history.replaceState({}, '', '/t/acme/billing/seats')
      render(<App basename="/t/acme" remotes={BILLING} notices={createStore<AppNotices>({ banners: [{ kind: 'seats-full', seats: 5 }] })} />)
      const mounted = remoteMounted.mock.calls.length
      fireEvent.click(screen.getByRole('link', { name: 'Buy seats' }))
      expect(window.location.pathname + window.location.search).toBe('/t/acme/billing/seats?buy=1')
      expect(remoteMounted.mock.calls.length).toBeGreaterThan(mounted)
    })

    it('keeps the hash for the part of the page to show', () => {
      grant('manage:payment-method')
      renderWith([{ kind: 'past-due' }])
      fireEvent.click(screen.getByRole('link', { name: 'Update payment method' }))
      expect(window.location.pathname + window.location.hash).toBe('/t/acme/billing/invoices#payment')
    })

    it('gives an admin Buy seats and Buy tokens, but no Upgrade and no payment link', () => {
      grant('manage:subscription')
      renderWith([{ kind: 'past-due' }, { kind: 'seats-full', seats: 5 }, { kind: 'quota', state: 'exceeded' }, { kind: 'trial', days: 2 }])
      expect(noticeLinks().map((l) => l.textContent)).toEqual(['Buy seats', 'Buy tokens'])
    })

    it('offers no link where the billing remote is not served, or to a user who may do none of it', () => {
      grant('change:plan', 'manage:payment-method', 'manage:subscription')
      renderWith([{ kind: 'trial', days: 3 }, { kind: 'past-due' }, { kind: 'seats-full', seats: 5 }], new Set(['dashboard']))
      expect(noticeLinks()).toEqual([])
      cleanup()
      frame.perms.clear()
      renderWith([{ kind: 'trial', days: 3 }, { kind: 'past-due' }, { kind: 'seats-full', seats: 5 }])
      expect(noticeLinks()).toEqual([])
    })

    it('words the quota banner, and closes the warning (not "reached") until the page loads again', () => {
      renderWith([{ kind: 'quota', state: 'warning', percent: 87 }])
      expect(screen.getByRole('status')).toHaveTextContent('LLM tokens 87 % used')
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
      expect(screen.queryByText(/LLM tokens/)).not.toBeInTheDocument()
      cleanup()
      renderWith([{ kind: 'quota', state: 'exceeded' }])
      expect(screen.getByRole('status')).toHaveTextContent('LLM token quota reached')
      expect(screen.queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument()
    })

    it('gives the owner Reactivate on the read-only notice, nobody else, and nothing where billing is not served', () => {
      readOnly = true
      grant('change:plan')
      renderWith([])
      expect(screen.getByRole('link', { name: 'Reactivate' })).toHaveAttribute('href', '/t/acme/billing/invoices#reactivate')
      fireEvent.click(screen.getByRole('link', { name: 'Reactivate' }))
      expect(window.location.pathname + window.location.hash).toBe('/t/acme/billing/invoices#reactivate')
      cleanup()
      renderWith([], new Set(['dashboard']))
      expect(screen.queryByRole('link', { name: 'Reactivate' })).not.toBeInTheDocument()
      cleanup()
      frame.perms.clear()
      renderWith([])
      expect(screen.queryByRole('link', { name: 'Reactivate' })).not.toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent(/read-only/i)
      readOnly = false
    })

    it('counts the click on an action by its banner and its name, and not a new-tab click', () => {
      grant('manage:subscription', 'change:plan', 'manage:payment-method')
      const counted = vi.fn()
      window.history.replaceState({}, '', '/t/acme/dashboard')
      render(
        <App
          basename="/t/acme"
          remotes={BILLING}
          onBannerAction={counted}
          notices={createStore<AppNotices>({ banners: [{ kind: 'seats-full', seats: 5 }, { kind: 'quota', state: 'exceeded' }, { kind: 'ownerless' }] as AppNotices['banners'] })}
        />,
      )
      fireEvent.click(screen.getByRole('link', { name: 'Buy seats' }), { ctrlKey: true })
      expect(counted).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('link', { name: 'Buy seats' }))
      fireEvent.click(screen.getByRole('link', { name: 'Buy tokens' }))
      fireEvent.click(screen.getByRole('link', { name: 'Upgrade' }))
      expect(counted.mock.calls).toEqual([['seats_full', 'buy_seats'], ['quota_exceeded', 'buy_tokens'], ['quota_exceeded', 'upgrade']])
    })

    it('counts Reactivate as an action of the read-only notice', () => {
      readOnly = true
      grant('change:plan')
      const counted = vi.fn()
      window.history.replaceState({}, '', '/t/acme/dashboard')
      render(<App basename="/t/acme" remotes={BILLING} onBannerAction={counted} notices={createStore<AppNotices>({ banners: [] })} />)
      fireEvent.click(screen.getByRole('link', { name: 'Reactivate' }))
      expect(counted).toHaveBeenCalledWith('read_only', 'reactivate')
    })

    it('leaves a new-tab click to the browser', () => {
      grant('manage:subscription')
      renderWith([{ kind: 'seats-full', seats: 5 }])
      // Not cancelled: the browser opens the link itself (a new tab), the router does not move.
      expect(fireEvent.click(screen.getByRole('link', { name: 'Buy seats' }), { ctrlKey: true })).toBe(true)
    })
  })

  it.each([
    [1, '1 day left in your trial'],
    [0, 'Your trial ends within a day'],
  ])('says %i trial days left in words', (days, words) => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" notices={createStore<AppNotices>({ banners: [{ kind: 'trial', days }] })} />)
    expect(screen.getByRole('status')).toHaveTextContent(words)
  })

  it('says the trial has ended once its end has passed', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" notices={createStore<AppNotices>({ banners: [{ kind: 'trial-ended' }] })} />)
    expect(screen.getByRole('status')).toHaveTextContent('Your trial has ended')
  })

  it("adds the grace end date to the read-only notice when IAM gives one (P-1 read_only_until)", () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    readOnly = true
    try {
      render(<App basename="/t/acme" notices={createStore<AppNotices>({ banners: [], readOnlyUntil: '2026-12-24T10:00:00Z' })} />)
      expect(screen.getByRole('status')).toHaveTextContent('Workspace is read-only (subscription ended). Access ends on Dec 24, 2026.')
    } finally {
      readOnly = false
    }
  })

  it('offers a reload when a new version is live, and only then', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const { rerender } = render(<App basename="/t/acme" />)
    expect(screen.queryByText('A new version is available.')).toBeNull()
    appUpdate.available = true
    try {
      rerender(<App basename="/t/acme" />)
      expect(screen.getByRole('status')).toHaveTextContent('A new version is available.')
      fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
      expect(appUpdate.reload).toHaveBeenCalledOnce()
    } finally {
      appUpdate.available = false
    }
  })

  it('works from the site root without a basename', () => {
    window.history.replaceState({}, '', '/')
    render(<App />)
    expect(window.location.pathname).toBe('/dashboard')
    expect(screen.getByTestId('remote')).toBeInTheDocument()
  })
})

describe('App, when its own screens fail to render', () => {
  // Logging and the web-error count under `mfe` are the SDK boundary's own behaviour (tested in the SDK).
  it('shows the error page (words from the catalogue, not the error), and Try again recovers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}) // React reports the caught render error
    let fail = true
    boundaryProps.mockImplementation(() => {
      if (fail) throw new Error('internal detail the user must not see')
    })
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" />)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Something went wrong on this page.')
    expect(alert).not.toHaveTextContent('internal detail')
    expect(alert).toHaveFocus()

    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('remote')).toHaveAttribute('data-remote', DASHBOARD_REMOTE)
    boundaryProps.mockReset()
  })
})

describe('App sidebar (app-chrome handoff, option A)', () => {
  const ALL = new Set(['dashboard', 'tenders', 'drafting', 'workflows', 'admin', 'me'])
  const nav = () => within(screen.getByRole('navigation', { name: 'Sections' }))
  const aside = () => screen.getByRole('complementary', { name: 'Workspace and sections' })
  const sidebar = () => within(aside())
  
  afterEach(() => {
    frame.admin = false
    frame.workflows = true
    frame.on = true
    frame.perms.clear()
    frame.draftingRoutes = false
    frame.user = { sub: 'u-1', name: 'Ada Lovelace', email: 'ada@acme.com' }
    frame.workspace = { realm: 'tenant-acme', trial: false, slug: 'acme' }
    frame.signOut.mockClear()
    frame.switchWorkspace.mockReset().mockResolvedValue(undefined)
    remoteMounted.mockClear()
    permissionAsked.mockClear()
  })

  it('links to each served remote under the basename, and marks the current section', () => {
    window.history.replaceState({}, '', '/t/acme/tenders/T-1')
    render(<App basename="/t/acme" remotes={new Set(['dashboard', 'tenders'])} />)
    const links = nav().getAllByRole('link')
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Dashboard', '/t/acme/dashboard'],
      ['All tenders', '/t/acme/tenders'],
      ['Intake inbox', '/t/acme/tenders/intake'],
    ])
    // Tenders opens its sub-menu (the section is current, so it starts open); a tender's page is under All tenders.
    expect(nav().getByRole('button', { name: 'Tenders' })).toHaveAttribute('aria-expanded', 'true')
    expect(nav().getByRole('link', { name: 'All tenders' })).toHaveAttribute('aria-current', 'page')
    expect(nav().getByRole('link', { name: 'Intake inbox' })).not.toHaveAttribute('aria-current')
    expect(nav().getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
  })

  it('draws All tenders and Intake inbox under Tenders, and marks Intake inbox on its page', () => {
    window.history.replaceState({}, '', '/t/acme/tenders/intake')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().getByRole('link', { name: 'Intake inbox' })).toHaveAttribute('aria-current', 'page')
    expect(nav().getByRole('link', { name: 'All tenders' })).not.toHaveAttribute('aria-current')
    fireEvent.click(nav().getByRole('button', { name: 'Tenders' }))
    expect(nav().queryByRole('link', { name: 'All tenders' })).toBeNull()
  })

  it('draws All workflows, Modules and Starters under Workflows, and marks the one whose page is open', () => {
    window.history.replaceState({}, '', '/t/acme/workflows/some-id')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().getByRole('button', { name: 'Workflows' })).toHaveAttribute('aria-expanded', 'true')
    expect(nav().getByRole('link', { name: 'All workflows' })).toHaveAttribute('aria-current', 'page')
    expect(nav().getByRole('link', { name: 'Modules' })).toHaveAttribute('href', '/t/acme/workflows/modules')
    expect(nav().getByRole('link', { name: 'Starters' })).toHaveAttribute('href', '/t/acme/workflows/starters')
    expect(nav().getByRole('link', { name: 'Modules' })).not.toHaveAttribute('aria-current')
    // Connectors is only for who may manage connector credentials; the test's permission stub says no.
    expect(permissionAsked).toHaveBeenCalledWith('manage:connector-credentials')
  })

  it('draws Overview, Section workspace, Generation and Approve & sign under Drafting, and marks the open one', () => {
    window.history.replaceState({}, '', '/t/acme/drafting/generate/gen-tech-1')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().getByRole('button', { name: 'Drafting' })).toHaveAttribute('aria-expanded', 'true')
    expect(nav().getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/t/acme/drafting')
    expect(nav().getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current')
    expect(nav().getByRole('link', { name: 'Section workspace' })).toHaveAttribute('href', '/t/acme/drafting/sections/sec-methodology?mode=draft')
    expect(nav().getByRole('link', { name: 'Generation' })).toHaveAttribute('aria-current', 'page')
    expect(nav().getByRole('link', { name: 'Approve & sign' })).toHaveAttribute('href', '/t/acme/drafting/approve/apr-tech-1')
  })

  it('draws Overview and Ask only under Drafting once mfe-drafting serves its tender routes (SH-2, flag shell.drafting.tenderRoutes)', () => {
    frame.draftingRoutes = true
    window.history.replaceState({}, '', '/t/acme/drafting/ask')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/t/acme/drafting')
    expect(nav().getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current')
    expect(nav().getByRole('link', { name: 'Ask' })).toHaveAttribute('href', '/t/acme/drafting/ask')
    expect(nav().getByRole('link', { name: 'Ask' })).toHaveAttribute('aria-current', 'page')
    // the fixture record links are gone
    for (const gone of ['Section workspace', 'Generation', 'Approve & sign']) expect(nav().queryByRole('link', { name: gone })).not.toBeInTheDocument()
  })

  it('keeps the sample record links under Drafting while the flag is off (the default)', () => {
    window.history.replaceState({}, '', '/t/acme/drafting')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().queryByRole('link', { name: 'Ask' })).not.toBeInTheDocument()
    expect(nav().getByRole('link', { name: 'Section workspace' })).toBeInTheDocument()
  })

  it('marks Overview on the drafting index', () => {
    window.history.replaceState({}, '', '/t/acme/drafting')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
    expect(nav().getByRole('link', { name: 'Generation' })).not.toHaveAttribute('aria-current')
  })

  it('marks Modules, not All workflows, on a module page', () => {
    window.history.replaceState({}, '', '/t/acme/workflows/modules/m-1')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().getByRole('link', { name: 'Modules' })).toHaveAttribute('aria-current', 'page')
    expect(nav().getByRole('link', { name: 'All workflows' })).not.toHaveAttribute('aria-current')
  })

  it('shows Workflows only to a user who holds read:workflows (a plain member has none)', () => {
    frame.workflows = false
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" remotes={ALL} />)
    // Tenders opens a sub-menu, so it is a button, not a link.
    expect(nav().getAllByRole('link').map((l) => l.textContent)).toEqual(['Dashboard'])
    expect(nav().getByRole('button', { name: 'Tenders' })).toBeInTheDocument()
    expect(nav().getByRole('button', { name: 'Drafting' })).toBeInTheDocument()
    expect(nav().queryByRole('button', { name: 'Workflows' })).toBeNull()
    expect(permissionAsked).toHaveBeenCalledWith('read:workflows')
  })

  it('lists the sections in a fixed order, and none when the manifest serves none', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const { unmount } = render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().getAllByRole('link').map((l) => l.textContent)).toEqual(['Dashboard'])
    expect(nav().getByRole('button', { name: 'Tenders' })).toHaveAttribute('aria-expanded', 'false')
    expect(nav().getByRole('button', { name: 'Drafting' })).toHaveAttribute('aria-expanded', 'false')
    expect(nav().getByRole('button', { name: 'Workflows' })).toHaveAttribute('aria-expanded', 'false')
    unmount()
    render(<App basename="/t/acme" />)
    expect(nav().queryAllByRole('link')).toEqual([])
  })

  it('shows Admin only to a user who may manage members, and only when mfe-admin is served', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const { rerender } = render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().queryByRole('link', { name: 'Admin' })).toBeNull()
    expect(permissionAsked).toHaveBeenCalledWith('manage:members')
    frame.admin = true
    rerender(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().getByRole('button', { name: 'Admin' })).toHaveAttribute('aria-expanded', 'false')
    rerender(<App basename="/t/acme" remotes={new Set(['dashboard'])} />)
    expect(nav().queryByRole('button', { name: 'Admin' })).toBeNull()
  })

  it('shows Plan & Billing only to a user who may read billing, and only when mfe-billing is served', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const withBilling = new Set([...ALL, 'billing'])
    const { rerender } = render(<App basename="/t/acme" remotes={withBilling} />)
    expect(nav().queryByRole('button', { name: 'Plan & Billing' })).toBeNull()
    expect(permissionAsked).toHaveBeenCalledWith('read:billing')
    frame.admin = true
    rerender(<App basename="/t/acme" remotes={withBilling} />)
    expect(nav().getByRole('button', { name: 'Plan & Billing' })).toHaveAttribute('aria-expanded', 'false')
    rerender(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().queryByRole('button', { name: 'Plan & Billing' })).toBeNull()
  })

  it('draws Plan & Billing\'s pages as a tree while a billing page is open, and marks Plan only on /billing itself', () => {
    frame.admin = true
    const remotes = new Set([...ALL, 'billing'])
    window.history.replaceState({}, '', '/t/acme/billing/seats')
    const { unmount } = render(<App basename="/t/acme" remotes={remotes} />)
    expect(nav().getByRole('button', { name: 'Plan & Billing' })).toHaveAttribute('aria-expanded', 'true')
    expect(nav().getByRole('link', { name: 'Seats' })).toHaveAttribute('href', '/t/acme/billing/seats')
    expect(nav().getByRole('link', { name: 'Seats' })).toHaveAttribute('aria-current', 'page')
    expect(nav().getByRole('link', { name: 'Plan' })).toHaveAttribute('href', '/t/acme/billing')
    expect(nav().getByRole('link', { name: 'Plan' })).not.toHaveAttribute('aria-current')
    for (const [name, href] of [['Usage', '/billing/usage'], ['Add-ons', '/billing/add-ons'], ['Invoices', '/billing/invoices'], ['History', '/billing/history']]) {
      expect(nav().getByRole('link', { name: name! })).toHaveAttribute('href', `/t/acme${href}`)
    }
    unmount()
    window.history.replaceState({}, '', '/t/acme/billing')
    render(<App basename="/t/acme" remotes={remotes} />)
    expect(nav().getByRole('link', { name: 'Plan' })).toHaveAttribute('aria-current', 'page')
    expect(nav().getByRole('link', { name: 'Seats' })).not.toHaveAttribute('aria-current')
  })

  it('draws Admin\'s sections as a tree under it while an admin page is open, and nowhere else', () => {
    frame.admin = true
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const { unmount } = render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().queryByRole('link', { name: 'Users' })).toBeNull()
    unmount()
    window.history.replaceState({}, '', '/t/acme/admin/departments')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(nav().getAllByRole('link').map((l) => l.textContent)).toEqual([
      'Dashboard', 'Users', 'Departments', 'Group mappings', 'Settings', 'Audit log', 'Knowledge',
    ])
    expect(nav().getByRole('link', { name: 'Knowledge' })).toHaveAttribute('href', '/t/acme/admin/knowledge')
    expect(nav().getByRole('link', { name: 'Audit log' })).toHaveAttribute('href', '/t/acme/admin/audit')
    expect(nav().getByRole('link', { name: 'Departments' })).toHaveAttribute('aria-current', 'page')
    expect(nav().getByRole('link', { name: 'Users' })).not.toHaveAttribute('aria-current')
    expect(nav().getByRole('button', { name: 'Admin' })).toHaveAttribute('aria-expanded', 'true')
    // Each sub-menu item has its own icon, and no line is drawn down the menu.
    for (const name of ['Users', 'Departments', 'Group mappings', 'Settings', 'Audit log', 'Knowledge']) {
      expect(nav().getByRole('link', { name }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    }
    expect(nav().getByRole('link', { name: 'Users' }).className).toContain('border-s')
  })

  it('opens and closes Admin\'s sub-menu with a click, and opens a page only from a sub-menu item', () => {
    frame.admin = true
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" remotes={ALL} />)
    const admin = () => nav().getByRole('button', { name: 'Admin' })
    fireEvent.click(admin())
    expect(admin()).toHaveAttribute('aria-expanded', 'true')
    expect(window.location.pathname).toBe('/t/acme/dashboard') // no page opened by the click
    expect(nav().getByRole('link', { name: 'Users' })).toBeInTheDocument()
    fireEvent.click(admin())
    expect(admin()).toHaveAttribute('aria-expanded', 'false')
    expect(nav().queryByRole('link', { name: 'Users' })).toBeNull()
    fireEvent.click(admin())
    fireEvent.click(nav().getByRole('link', { name: 'Users' }))
    expect(window.location.pathname).toBe('/t/acme/admin/users')
  })


  it.each([
    ['admin', '/t/acme/admin/users', 'Loading admin…'],
    ['me', '/t/acme/me/profile', 'Loading your account…'],
    ['billing', '/t/acme/billing/usage', 'Loading plan and billing…'],
  ])('renders the %s remote under its route, with no props', (name, path, loading) => {
    window.history.replaceState({}, '', path)
    render(<App basename="/t/acme" />)
    const boundary = screen.getByTestId('remote')
    expect(boundary).toHaveAttribute('data-remote', name)
    expect([ADMIN_REMOTE, ACCOUNT_REMOTE, BILLING_REMOTE]).toContain(name)
    expect(screen.getByTestId('fallback')).toHaveTextContent(loading)
    expect(routeTemplate).toHaveBeenCalledWith(`/t/:slug/${name}`)
    expect(boundaryProps).toHaveBeenLastCalledWith(undefined)
    expect(window.location.pathname).toBe(path)
  })

  it('follows a link with its own router (no page load), and opens the start of the section the user is in', () => {
    window.history.replaceState({}, '', '/t/acme/tenders/T-1')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(remoteMounted).toHaveBeenCalledTimes(1)
    const click = fireEvent.click(nav().getByRole('link', { name: 'Dashboard' }))
    expect(click).toBe(false) // default prevented: no page load
    expect(window.location.pathname).toBe('/t/acme/dashboard')
    expect(screen.getByTestId('remote')).toHaveAttribute('data-remote', DASHBOARD_REMOTE)
    expect(nav().getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
    // The remote runs its own router: the same section's link mounts it again at its start page.
    fireEvent.click(nav().getByRole('link', { name: 'Dashboard' }))
    expect(remoteMounted).toHaveBeenCalledTimes(3)
    expect(remoteMounted).toHaveBeenLastCalledWith(DASHBOARD_REMOTE)
  })

  it("hands the SDK's navigator a navigate that remounts the section already mounted (handoff §3.3)", async () => {
    window.history.replaceState({}, '', '/t/acme/admin/settings')
    let navigate!: RouterNavigate
    render(<App basename="/t/acme" onRouter={(n) => (navigate = n)} />)
    expect(remoteMounted).toHaveBeenCalledTimes(1)
    // Another path in the same remote: the remote's own router would not follow, so it mounts again there.
    await act(async () => navigate('/admin/users'))
    expect(window.location.pathname).toBe('/t/acme/admin/users')
    expect(remoteMounted).toHaveBeenCalledTimes(2)
    expect(remoteMounted).toHaveBeenLastCalledWith(ADMIN_REMOTE)
    // Another section: that remote mounts once, as a route change does anyway.
    await act(async () => navigate('/me/profile', { replace: true }))
    expect(window.location.pathname).toBe('/t/acme/me/profile')
    expect(remoteMounted).toHaveBeenCalledTimes(3)
    expect(remoteMounted).toHaveBeenLastCalledWith(ACCOUNT_REMOTE)
  })

  it("decides by the section the shell's routes show, not the address bar a remote's own router moved", async () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    let navigate!: RouterNavigate
    render(<App basename="/t/acme" onRouter={(n) => (navigate = n)} />)
    expect(remoteMounted).toHaveBeenCalledTimes(1)
    // The dashboard's own router moves to a tenders path: the shell's routes still show the dashboard.
    window.history.pushState({}, '', '/t/acme/tenders/T-1')
    await act(async () => navigate('/dashboard/x'))
    // The dashboard element stays, so it is mounted again at the new path.
    expect(window.location.pathname).toBe('/t/acme/dashboard/x')
    expect(remoteMounted).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('remote')).toHaveAttribute('data-remote', DASHBOARD_REMOTE)
  })

  it('remounts nothing for a move that changes neither the path nor the query (no lost state, no loop)', async () => {
    window.history.replaceState({}, '', '/t/acme/admin/users?tab=1')
    let navigate!: RouterNavigate
    render(<App basename="/t/acme" onRouter={(n) => (navigate = n)} />)
    await act(async () => navigate('/admin/users?tab=1', { replace: true }))
    await act(async () => navigate('/admin/users?tab=1#row-3'))
    expect(remoteMounted).toHaveBeenCalledTimes(1)
    // A new query is a new page for the remote: it is mounted again there.
    await act(async () => navigate('/admin/users?tab=2'))
    expect(remoteMounted).toHaveBeenCalledTimes(2)
  })

  it('remounts the section already mounted from the site root too (no basename)', async () => {
    window.history.replaceState({}, '', '/tenders/T-1')
    let navigate!: RouterNavigate
    render(<App onRouter={(n) => (navigate = n)} />)
    expect(remoteMounted).toHaveBeenCalledTimes(1)
    await act(async () => navigate('/tenders/T-2'))
    expect(window.location.pathname).toBe('/tenders/T-2')
    expect(remoteMounted).toHaveBeenCalledTimes(2)
  })

  it('compares sections without case, as the routes match them', async () => {
    window.history.replaceState({}, '', '/t/acme/admin/settings')
    let navigate!: RouterNavigate
    render(<App basename="/t/acme" onRouter={(n) => (navigate = n)} />)
    await act(async () => navigate('/Admin/users'))
    expect(window.location.pathname).toBe('/t/acme/Admin/users')
    expect(remoteMounted).toHaveBeenCalledTimes(2)
    expect(sameSection('/Admin/users', '/admin/settings')).toBe(true)
    expect(sameSection('/admin', '/me')).toBe(false)
  })

  it('does nothing once the app is gone: no page load, no URL change (the screen that replaced it stays)', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    const replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
    window.history.replaceState({}, '', '/t/acme/admin/settings')
    let navigate!: RouterNavigate
    const { unmount } = render(<App basename="/t/acme" onRouter={(n) => (navigate = n)} />)
    // While mounted, re-registrations on each move keep the router reachable.
    await act(async () => navigate('/admin/users'))
    await act(async () => navigate('/admin/roles'))
    expect(window.location.pathname).toBe('/t/acme/admin/roles')
    unmount()
    navigate('/tenders/T-2')
    navigate('/me', { replace: true })
    expect(window.location.pathname).toBe('/t/acme/admin/roles')
    expect(assign).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    assign.mockRestore()
    replace.mockRestore()
  })

  it('compares an encoded section as the routes decode it', async () => {
    window.history.replaceState({}, '', '/t/acme/admin/settings')
    let navigate!: RouterNavigate
    render(<App basename="/t/acme" onRouter={(n) => (navigate = n)} />)
    await act(async () => navigate('/%61dmin/users'))
    expect(remoteMounted).toHaveBeenCalledTimes(2)
    expect(sameSection('/%61dmin/users', '/admin')).toBe(true)
    // A malformed escape is compared as written.
    expect(sameSection('/%E0%A4%A/x', '/%e0%a4%a')).toBe(true)
    expect(sameSection('/%E0%A4%A', '/admin')).toBe(false)
  })

  it('names a path’s section by its first segment', () => {
    expect(sectionOf('/tenders/T-1/documents')).toBe('/tenders')
    expect(sectionOf('/admin?tab=1')).toBe('/admin')
    expect(sectionOf('/me#top')).toBe('/me')
    expect(sectionOf('/')).toBe('/')
    expect(sectionOf('')).toBe('/')
  })

  it('leaves a new-tab click to the browser', () => {
    window.history.replaceState({}, '', '/t/acme/tenders')
    render(<App basename="/t/acme" remotes={ALL} />)
    // Seen after the shell's handler, then stopped so the test DOM does not follow the link itself.
    let prevented: boolean | undefined
    const record = (e: Event) => {
      prevented = e.defaultPrevented
      e.preventDefault()
    }
    document.addEventListener('click', record)
    try {
      fireEvent.click(nav().getByRole('link', { name: 'Dashboard' }), { ctrlKey: true })
    } finally {
      document.removeEventListener('click', record)
    }
    expect(prevented).toBe(false)
    expect(window.location.pathname).toBe('/t/acme/tenders')
    expect(screen.getByTestId('remote')).toHaveAttribute('data-remote', TENDERS_REMOTE)
  })

  it('names the user in the top bar and links My account when mfe-me is served; the sidebar has none of them', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(sidebar().queryByText('Ada Lovelace')).toBeNull()
    expect(sidebar().queryByText('acme')).toBeNull()
    expect(sidebar().queryByRole('button', { name: 'Sign out' })).toBeNull()
    expect(sidebar().queryByRole('link', { name: 'My account' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    fireEvent.click(screen.getByRole('link', { name: 'My account' }))
    expect(window.location.pathname).toBe('/t/acme/me')
    expect(screen.getByTestId('remote')).toHaveAttribute('data-remote', ACCOUNT_REMOTE)
  })

  it('shows the email when the user has no name, and no My account without mfe-me', () => {
    frame.user = { sub: 'u-1', email: 'ada@acme.com' }
    frame.workspace = { realm: 'trial', trial: true }
    window.history.replaceState({}, '', '/dashboard')
    render(<App remotes={new Set(['dashboard'])} />)
    fireEvent.click(screen.getByRole('button', { name: /ada@acme.com/ }))
    expect(screen.queryByRole('link', { name: 'My account' })).toBeNull()
  })

  it('shows the name alone when the user has no email, and nothing of a user the SDK does not have', () => {
    frame.user = { sub: 'u-1', name: 'Ada Lovelace' }
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const { unmount } = render(<App basename="/t/acme" />)
    expect(screen.getByRole('button', { name: 'Ada Lovelace' })).toBeInTheDocument()
    expect(screen.queryByText('ada@acme.com')).toBeNull()
    unmount()
    frame.user = undefined
    render(<App basename="/t/acme" />)
    expect(screen.queryByRole('button', { name: 'Ada Lovelace' })).toBeNull()
  })

  it('keeps the user menu, labelled "My account", for a user with neither name nor email (a profile not made yet)', () => {
    frame.user = { sub: 'u-1' }
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" />)
    fireEvent.click(screen.getByRole('button', { name: 'My account' }))
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('on a narrow screen, the bar opens and closes the sidebar, and a link or Escape closes it', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" remotes={ALL} />)
    const toggle = () => screen.getByRole('button', { name: /menu$/ })
    expect(toggle()).toHaveAccessibleName('Open menu')
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    expect(toggle()).toHaveAttribute('aria-controls', aside().id)
    expect(aside()).toHaveClass('invisible')
    fireEvent.click(toggle())
    expect(toggle()).toHaveAccessibleName('Close menu')
    expect(aside()).not.toHaveClass('invisible')
    // A link closes it.
    fireEvent.click(nav().getByRole('link', { name: 'Dashboard' }))
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    // Escape closes it; so does the backdrop.
    fireEvent.click(toggle())
    fireEvent.keyDown(nav().getByRole('link', { name: 'Dashboard' }), { key: 'Escape' })
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle())
    fireEvent.click(document.querySelector('[aria-hidden="true"].fixed')!)
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle())
    fireEvent.click(toggle())
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
  })

  it('the drawer is modal: focus moves into it, the page is inert, focus returns to the menu button, Escape works anywhere', () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" remotes={ALL} />)
    const toggle = () => screen.getByRole('button', { name: /menu$/ })
    const page = () => screen.getByTestId('remote').closest('[class*="flex-col"]')!
    expect(page()).not.toHaveAttribute('inert')
    toggle().focus()
    fireEvent.click(toggle())
    expect(nav().getByRole('link', { name: 'Dashboard' })).toHaveFocus()
    expect(page()).toHaveAttribute('inert')
    // Escape with focus anywhere closes it, and focus goes back to the menu button.
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    expect(toggle()).toHaveFocus()
    expect(page()).not.toHaveAttribute('inert')
    fireEvent.click(toggle())
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    // A link closes it too, with focus back on the menu button.
    nav().getByRole('link', { name: 'Dashboard' }).focus()
    fireEvent.click(nav().getByRole('link', { name: 'Dashboard' }))
    expect(toggle()).toHaveFocus()
    // The page can't take focus while it is inert; focus outside the drawer when it closes (the bar) stays there.
    fireEvent.click(toggle())
    toggle().focus()
    fireEvent.click(document.querySelector('[aria-hidden="true"].fixed')!)
    expect(toggle()).toHaveFocus()
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
  })

  it('closes the drawer when the screen becomes wide, and shows no tooltips in the drawer', () => {
    let onChange: (() => void) | undefined
    const mq = { matches: false, addEventListener: (_: string, l: () => void) => void (onChange = l), removeEventListener: vi.fn() }
    vi.spyOn(window, 'matchMedia').mockReturnValue(mq as unknown as MediaQueryList)
    let saved = true
    const preference = { collapsed: () => saved, setCollapsed: (c: boolean) => void (saved = c) }
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" remotes={ALL} sidebar={preference} />)
    const toggle = () => screen.getByRole('button', { name: /menu$/ })
    // Hidden beside the page (collapsed), the drawer opens all the same.
    expect(aside()).toHaveClass('lg:w-[4.5rem]!')
    fireEvent.click(toggle())
    expect(aside()).not.toHaveClass('invisible')
    onChange!() // still narrow: stays open
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    mq.matches = true
    act(() => onChange!())
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    expect(mq.removeEventListener).toHaveBeenCalled()
    vi.restoreAllMocks()
  })


  it("signs out through the SDK's useSignOut (global)", () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(frame.signOut).toHaveBeenCalledWith()
  })



  it('removes the push device before it signs out, and signs out even if that fails', async () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const order: string[] = []
    frame.signOut.mockImplementation(async () => void order.push('signOut'))
    const push = { state: () => 'on' as const, enable: vi.fn(), disable: vi.fn(async () => void order.push('disable')) }
    const { unmount } = render(<App basename="/t/acme" push={push} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(order).toEqual(['disable', 'signOut']))
    unmount()
    const failing = { state: () => 'on' as const, enable: vi.fn(), disable: vi.fn(async () => Promise.reject(new Error('down'))) }
    render(<App basename="/t/acme" push={failing} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(order).toEqual(['disable', 'signOut', 'signOut']))
  })

  it('signs out after at most two seconds when removing the push device hangs', async () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    frame.signOut.mockClear()
    const hung = { state: () => 'on' as const, enable: vi.fn(), disable: vi.fn<(signal?: AbortSignal) => Promise<void>>(() => new Promise<void>(() => {})) }
    render(<App basename="/t/acme" push={hung} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(frame.signOut).not.toHaveBeenCalled()
    expect(hung.disable.mock.calls[0]?.[0]).toBeInstanceOf(AbortSignal)
    await waitFor(() => expect(frame.signOut).toHaveBeenCalledTimes(1), { timeout: 3500 })
  })

  it("opens My account again from the top bar's menu while already in it (the section remounts)", () => {
    window.history.replaceState({}, '', '/t/acme/me/profile')
    render(<App basename="/t/acme" remotes={ALL} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }))
    fireEvent.click(screen.getByRole('link', { name: 'My account' }))
    expect(window.location.pathname).toBe('/t/acme/me')
  })

  it("shows the AI updates the gateway delivered in the bell, worded, linked under the workspace, and live (LLM spec H1)", async () => {
    const { parseLlmEvent } = await import('../../src/domain/rules/llmNotifications')
    const { frames } = await import('../fixtures/llmEvents')
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const updates = createStore<readonly import('../../src/domain/rules/llmNotifications').LlmUpdate[]>([])
    render(<App basename="/t/acme" remotes={ALL} llmUpdates={updates} />)
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }))
    expect(screen.queryByText('AI updates')).not.toBeInTheDocument()
    act(() => updates.set([parseLlmEvent('llm.GenerationCompleted', frames.completed())!]))
    const link = screen.getByRole('link', { name: 'Deliverable generated — Partly supported; 2 gaps, 1 failed' })
    expect(link.getAttribute('href')).toMatch(/^\/t\/acme\/drafting\/tenders\/[^/]+\/generations\/[^/]+$/)
    fireEvent.click(link)
    expect(window.location.pathname).toMatch(/^\/t\/acme\/drafting\/tenders\//)
  })

  it('marks the slot a remote loads into, with the "Oops!" heading for the screen shown when it cannot load', () => {
    window.history.replaceState({}, '', '/t/acme/tenders')
    render(<App basename="/t/acme" remotes={ALL} />)
    const slot = screen.getByTestId('remote').closest('.remote-slot') as HTMLElement
    expect(slot).not.toBeNull()
    expect(slot.style.getPropertyValue('--shell-oops')).toBe('"Oops!"')
  })

  it("hides the sidebar completely from the top bar's menu button, and shows it again", () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" remotes={ALL} />)
    const toggle = () => screen.getByRole('button', { name: 'Toggle sidebar' })
    expect(aside()).not.toHaveClass('lg:w-[4.5rem]!')
    expect(sidebar().queryByRole('button', { name: /^(Collapse|Expand) sidebar$/ })).toBeNull() // no button at the bottom of the sidebar
    fireEvent.click(toggle())
    expect(aside()).toHaveClass('lg:w-[4.5rem]!')
    fireEvent.click(toggle())
    expect(aside()).not.toHaveClass('lg:w-[4.5rem]!')
  })

  it('starts hidden when the user chose so, and saves each choice', () => {
    let saved = true
    const sidebarPreference = { collapsed: () => saved, setCollapsed: vi.fn((c: boolean) => void (saved = c)) }
    window.history.replaceState({}, '', '/t/acme/dashboard')
    const { unmount } = render(<App basename="/t/acme" sidebar={sidebarPreference} />)
    const toggle = () => screen.getByRole('button', { name: 'Toggle sidebar' })
    expect(aside()).toHaveClass('lg:w-[4.5rem]!')
    fireEvent.click(toggle())
    expect(sidebarPreference.setCollapsed).toHaveBeenLastCalledWith(false)
    fireEvent.click(toggle())
    expect(sidebarPreference.setCollapsed).toHaveBeenLastCalledWith(true)
    // A page load starts as the user left it.
    unmount()
    render(<App basename="/t/acme" sidebar={sidebarPreference} />)
    expect(aside()).toHaveClass('lg:w-[4.5rem]!')
  })

  it('gives each section its icon, and the Admin entry point its own group', () => {
    frame.admin = true
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" remotes={ALL} />)
    const svgs = nav()
      .getAllByRole('link')
      .map((l) => l.querySelector('svg')?.getAttribute('aria-hidden'))
    expect(svgs).toEqual(['true'])
    expect(nav().getByRole('button', { name: 'Drafting' }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(nav().getByRole('button', { name: 'Workflows' }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    // Admin is in the same list, as a button that opens its sub-menu.
    expect(nav().getAllByRole('list')).toHaveLength(1)
    expect(nav().getByRole('button', { name: 'Tenders' }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(nav().getByRole('button', { name: 'Admin' }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('is off where the runtime config sets shell.frame to false', () => {
    frame.on = false
    window.history.replaceState({}, '', '/t/acme/dashboard')
    render(<App basename="/t/acme" remotes={ALL} />)
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(document.documentElement.style.getPropertyValue('--shell-header-height')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--shell-sidebar-width')).toBe('')
    expect(screen.getByTestId('remote')).toBeInTheDocument()
  })
})

describe('AppSidebar', () => {
  it('draws a generic icon for a section it has none for (a future remote)', async () => {
    const { AppSidebar } = await import('../../src/presentation/widgets/AppSidebar')
    const link = { id: 'reports', label: 'Reports', to: '/reports', href: '/t/acme/reports', current: false }
    render(<AppSidebar links={[link]} onNavigate={() => {}} />)
    expect(screen.getByRole('link', { name: 'Reports' }).querySelector('svg')).not.toBeNull()
  })

  it('opens and closes its drawer without an onDrawerChange, ignoring keys other than Escape', async () => {
    const { AppSidebar } = await import('../../src/presentation/widgets/AppSidebar')
    render(<AppSidebar links={[]} onNavigate={() => {}} />)
    const toggle = screen.getByRole('button', { name: 'Open menu' })
    fireEvent.click(toggle)
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    // Focus outside the drawer (on the menu button) stays where it is.
    toggle.focus()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveFocus()
  })
})
