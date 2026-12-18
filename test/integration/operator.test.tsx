// The operator deployment's path (startOperator): sign-in by click only, no PUB-1, no P-35, no /t/ URL,
// the operator remote under /operator, a UI subject for the platform operator.
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IdentityProvider, SessionState } from '@bcbp-solutions-fzc-llc/frontend-sdk/auth'
import type { RuntimeConfig } from '@bcbp-solutions-fzc-llc/frontend-sdk/config'
import { hasPermission, setAuthorizer, setAuthzSubject, denyAll } from '@bcbp-solutions-fzc-llc/frontend-sdk/authz'

const loadManifest = vi.hoisted(() => vi.fn(async () => ({})))
const startVersionPolling = vi.hoisted(() => vi.fn())
const resolve = vi.hoisted(() => vi.fn())
const remoteHooks = vi.hoisted(
  () => ({}) as { signOut?: (o?: { global?: boolean }) => Promise<void>; switchTo?: (id: string) => Promise<void>; fail?: boolean },
)
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/mfe', () => ({ loadManifest, startVersionPolling }))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/react', async (original) => {
  const real = await original<typeof import('@bcbp-solutions-fzc-llc/frontend-sdk/react')>()
  return {
    ...real,
    useLocale: () => ({ locale: 'en' }),
    // A stand-in for mfe-operator that reads what a remote reads: the SDK's sign-out and switch hooks.
    RemoteBoundary: function Remote({ remote, module }: { remote: string; module: string }) {
      if (remoteHooks.fail) throw new Error('render failed')
      remoteHooks.signOut = real.useSignOut()
      remoteHooks.switchTo = real.useSwitchWorkspace()
      return <p>remote {remote} {module} at {window.location.pathname}</p>
    },
  }
})
vi.mock('../../src/infrastructure/api/iam', () => ({
  workspaceResolver: { resolve },
  sessionContextSource: { load: vi.fn() },
  loadSessionContextOnce: vi.fn(),
}))
vi.mock('../../src/infrastructure/storage/sharedTheme', () => ({ keepSharedTheme: vi.fn() }))

const { startOperator } = await import('../../src/app/bootstrap/operator')
const { resetScreen } = await import('../../src/app/layouts/screen')
const { registerShellMessages } = await import('../../src/infrastructure/i18n/shellMessages')

const OPERATOR = { realm: 'bcbp-platform', trial: false, operator: true }
const cfg = {
  auth: { operatorRealm: 'bcbp-platform', operatorClientId: 'platform-web', trialRealm: 'trial', paidRealmPrefix: 'tenant-', workspacePathPrefix: '/t/' },
  i18n: { defaultLocale: 'en', supportedLocales: ['en'] },
} as unknown as RuntimeConfig

let subscriber: ((s: SessionState) => void) | undefined
const idp = {
  login: vi.fn(async () => {}),
  logout: vi.fn(async () => {}),
  subscribe: vi.fn((l: (s: SessionState) => void) => {
    subscriber = l
    return () => {}
  }),
}
const run = (session: Parameters<typeof startOperator>[0]['session']) =>
  act(() => startOperator({ cfg, idp: idp as unknown as IdentityProvider, session }))

beforeEach(async () => {
  await registerShellMessages('en')
  document.body.innerHTML = '<div id="app"></div>'
  window.history.replaceState({}, '', '/')
  subscriber = undefined
  remoteHooks.fail = false
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
})

afterEach(() => {
  act(() => resetScreen())
  setAuthzSubject(undefined)
  setAuthorizer(denyAll)
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('operator deployment, signed out', () => {
  it('first visit: a button, never an automatic sign-in', async () => {
    await run({ status: 'anonymous', reason: 'none' })
    expect(screen.getByRole('dialog', { name: 'Platform operator console' })).toBeInTheDocument()
    expect(idp.login).not.toHaveBeenCalled()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in as platform operator' }))
    expect(idp.login).toHaveBeenCalledWith({ workspace: OPERATOR })
    expect(resolve).not.toHaveBeenCalled() // no PUB-1
  })

  it('after a sign-out: "You are signed out", then the operator realm', async () => {
    await run({ status: 'anonymous', reason: 'signed-out' })
    expect(screen.getByRole('dialog', { name: 'You are signed out' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }))
    expect(idp.login).toHaveBeenCalledWith({ workspace: OPERATOR })
  })

  it('a wrong device clock: the clock dialog, retry signs in to the operator realm', async () => {
    await run({ status: 'anonymous', reason: 'device-clock' })
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    expect(idp.login).toHaveBeenCalledWith({ workspace: OPERATOR })
  })
})

describe('operator deployment, signed in', () => {
  const session = { status: 'authenticated', user: { sub: 'op-1' }, workspace: OPERATOR, expiresAt: Date.now() + 60_000 } as const

  it('renders the operator remote under /operator, with no P-35, no workspace and no /t/ URL', async () => {
    await run(session)
    expect(screen.getByText(/remote operator \.\/App at \/operator/)).toBeInTheDocument()
    expect(window.location.pathname).toBe('/operator')
    expect(fetch).not.toHaveBeenCalled()
    expect(resolve).not.toHaveBeenCalled()
    expect(screen.queryByText(/could not load your permissions|context/i)).not.toBeInTheDocument()
    expect(loadManifest).toHaveBeenCalledOnce()
    expect(startVersionPolling).toHaveBeenCalledOnce()
  })

  it('mounts the billing remote under /operator/billing and draws a Billing menu beside Operator', async () => {
    window.history.replaceState({}, '', '/operator/billing/reconciliation')
    await run(session)
    expect(screen.getByText(/remote billing-operator \.\/App at \/operator\/billing\/reconciliation/)).toBeInTheDocument()
    const nav = screen.getByRole('navigation')
    const billing = within(nav).getByRole('button', { name: 'Billing' })
    expect(billing).toHaveAttribute('aria-expanded', 'true')
    for (const [name, to] of [['Shortfalls', 'shortfalls'], ['Reconciliation', 'reconciliation'], ['Price book', 'price-book'], ['Certifications', 'certifications'], ['Reports', 'reports']]) {
      expect(within(nav).getByRole('link', { name: name! })).toHaveAttribute('href', `/operator/billing/${to}`)
    }
    expect(within(nav).getByRole('link', { name: 'Reconciliation' })).toHaveAttribute('aria-current', 'page')
    // The console's own menu is not lit while a billing page is open.
    expect(within(nav).getByRole('button', { name: 'Operator' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('keeps the operator route the user opened', async () => {
    window.history.replaceState({}, '', '/operator/tenants?tab=trial')
    await run(session)
    expect(window.location.pathname).toBe('/operator/tenants')
  })

  it('gives the page the platform operator subject (a UI hint) and no tenant permission', async () => {
    await run(session)
    expect(hasPermission('manage', 'platform')).toBe(true)
    expect(hasPermission('read', 'tender')).toBe(false)
    expect(hasPermission('manage', 'members')).toBe(false)
  })

  it('"Session ended" signs in again to the operator realm without asking for a workspace', async () => {
    await run(session)
    act(() => subscriber!({ status: 'expired', workspace: OPERATOR, serverEnded: false, idle: false } as SessionState))
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
    expect(idp.login).not.toHaveBeenCalled()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }))
    await vi.waitFor(() => expect(idp.login).toHaveBeenCalledWith(expect.objectContaining({ workspace: OPERATOR })))
    expect(resolve).not.toHaveBeenCalled()
  })

  it("a remote's sign-out goes to the provider, and its switchWorkspace is refused (no tenants here)", async () => {
    await run(session)
    await remoteHooks.signOut!({ global: false })
    expect(idp.logout).toHaveBeenCalledWith({ global: false })
    await expect(remoteHooks.switchTo!('acme')).rejects.toThrow(/no tenant workspaces/)
  })

  it("an error in the operator screens shows the shell's error page, not a blank page", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}) // React reports the caught render error
    remoteHooks.fail = true
    await run(session)
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on this page.')
  })

  it('a sign-out unmounts the app, drops the subject and shows "You are signed out"', async () => {
    await run(session)
    act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' } as SessionState))
    expect(screen.queryByText(/remote operator/)).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'You are signed out' })).toBeInTheDocument()
    expect(hasPermission('manage', 'platform')).toBe(false)
  })
})
