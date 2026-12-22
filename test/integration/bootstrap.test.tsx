// The bootstrap's order and branches, with every SDK subpath replaced by a recording fake.
import * as llmFixtures from '../fixtures/llmEvents'
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionState, Workspace } from '@bcbp-solutions-fzc-llc/frontend-sdk/auth'
import { NetworkError, PlatformProblemTypes, parseProblemResponse } from '@bcbp-solutions-fzc-llc/frontend-sdk/problem'
import { mockProblem } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'

const calls: string[] = []
const record =
  (name: string, ret?: unknown) =>
  (...args: unknown[]) => {
    calls.push(name)
    sdk[name]?.(...args)
    return ret
  }
const sdk: Record<string, ((...args: unknown[]) => void) | undefined> = {}

const cfg = {
  api: { propagationAllowlist: [] },
  telemetry: { otlpBaseUrl: '/otel', sampleRatio: 1, logLevel: 'info' },
  auth: { workspacePathPrefix: '/t/', paidRealmPrefix: 'tenant-' },
  i18n: { defaultLocale: 'en', supportedLocales: ['en'] },
}
const acme: Workspace = { realm: 'tenant-acme', trial: false, slug: 'acme' }
const user = { sub: 'u-1', email: 'ada@acme.com' }

let initResult: SessionState
let subscriber: ((s: SessionState) => void) | undefined
const idp = {
  init: vi.fn(async () => initResult),
  login: vi.fn(async () => {}),
  logout: vi.fn(async () => {}),
  switchWorkspace: vi.fn(async () => {}),
  subscribe: vi.fn((l: (s: SessionState) => void) => {
    subscriber = l
    return () => {}
  }),
}
const chooseWorkspace = vi.fn<() => Promise<Workspace | undefined>>()
const signInAgain = vi.fn(async (o: { ask: () => Promise<Workspace> }) => {
  await o.ask()
})
const isWrongWorkspace = vi.fn(() => false)
const loadContext = vi.fn()
const loadTenant = vi.fn()
const loadUnread = vi.fn()
const loadQuota = vi.fn()
const loadSeats = vi.fn()
let appNotices: { get(): { banners: unknown[]; readOnlyUntil?: string } } | undefined
let appPush: unknown
let appBannerAction: ((banner: string, action: string) => void) | undefined
const flagValues = vi.hoisted(() => ({}) as Record<string, unknown>)
let appUnread: { get(): number | undefined } | undefined
let appLlm: { get(): readonly { kind: string }[] } | undefined
const llmOpen = vi.hoisted(() => vi.fn())
let appRemotes: ReadonlySet<string> | undefined
let appSidebar: unknown
const killed = new Set<string>()
const resolve = vi.fn<(id: string) => Promise<Workspace | undefined>>()
const logger = { warn: vi.fn(), error: vi.fn() }
const loadManifest = vi.fn(async (): Promise<Record<string, unknown>> => ({}))
const loadRuntimeConfig = vi.fn(async () => cfg)
const initializeCore = vi.fn()
const i18nOptions: { detect?: () => string | undefined }[] = []
let navigator: ((appId: string, path: string) => void) | undefined
let duringI18n: (() => void) | undefined
let shellProps: Record<string, unknown> = {}

vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/core', () => ({
  initializeCore: (...a: unknown[]) => (calls.push('initializeCore'), initializeCore(...a)),
}))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/config', () => ({
  loadRuntimeConfig: () => (calls.push('loadRuntimeConfig'), loadRuntimeConfig()),
  setRuntimeConfig: record('setRuntimeConfig'),
}))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/tracing', () => ({ initializeTracing: record('initializeTracing') }))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/logging', () => ({
  initializeLogging: record('initializeLogging'),
  getLogger: () => logger,
}))
const metricPoints = vi.hoisted(() => [] as { name: string; v: number; labels?: Record<string, string> }[])
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/metrics', () => ({
  initializeMetrics: record('initializeMetrics'),
  startWebVitals: record('startWebVitals'),
  // The shell's Tier 3 instruments: every point recorded, by metric name.
  getServiceMeter: () => ({
    counter: (name: string) => ({ add: (v: number, labels?: Record<string, string>) => metricPoints.push({ name, v, ...(labels ? { labels } : {}) }) }),
    histogram: (name: string) => ({ record: (v: number, labels?: Record<string, string>) => metricPoints.push({ name, v, ...(labels ? { labels } : {}) }) }),
  }),
}))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/flags', () => ({
  setFlagProvider: record('setFlagProvider'),
  runtimeConfigFlagProvider: () => 'runtime-flags',
  sessionContextFlagProvider: () => 'context-flags',
  isRemoteKilled: (name: string) => killed.has(name),
  getFlag: (key: string, fallback: unknown) => (key in flagValues ? flagValues[key] : fallback),
}))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/auth', () => ({
  createOidcProvider: (...a: unknown[]) => (calls.push('createOidcProvider'), void a, idp),
  initializeAuth: () => (calls.push('initializeAuth'), 'token-source'),
  chooseWorkspace: () => chooseWorkspace(),
  isWrongWorkspace: () => isWrongWorkspace(),
  rememberWorkspace: (w: Workspace & { slug: string }) => {
    calls.push('rememberWorkspace')
    window.history.replaceState({}, '', `/t/${w.slug}${window.location.pathname}`)
  },
  signInAgain: (o: { ask: () => Promise<Workspace> }) => signInAgain(o),
  slugFromPath: (p: string) => /^\/t\/([a-z0-9-]+)/.exec(p)?.[1],
}))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/http', () => ({ setTokenSource: record('setTokenSource') }))
const granted = new Set<string>()
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/authz', () => ({
  hasPermission: (action: string, resource: string) => granted.has(`${action}:${resource}`),
  roleMapAuthorizer: () => 'authorizer',
  setAuthorizer: record('setAuthorizer'),
  setAuthzSubject: record('setAuthzSubject'),
}))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/i18n', async (original) => {
  // The real catalogue functions, for the shell's text; recorded to check they run before any screen.
  const real = await original<typeof import('@bcbp-solutions-fzc-llc/frontend-sdk/i18n')>()
  return {
    ...real,
    registerNamespace: (...a: Parameters<typeof real.registerNamespace>) => (calls.push('registerNamespace'), real.registerNamespace(...a)),
    setLocale: (...a: Parameters<typeof real.setLocale>) => (calls.push('setLocale'), real.setLocale(...a)),
    initializeI18n: async (o: { detect?: () => string | undefined }) => {
      calls.push('initializeI18n')
      i18nOptions.push(o)
      duringI18n?.()
    },
  }
})
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/nav', () => ({
  registerNavigator: (n: (appId: string, path: string) => void) => {
    calls.push('registerNavigator')
    navigator = n
  },
}))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/mfe', () => ({
  loadManifest: () => (calls.push('loadManifest'), loadManifest()),
  startVersionPolling: record('startVersionPolling'),
}))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/security', () => ({
  installTrustedTypesPolicy: record('installTrustedTypesPolicy'),
}))
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/react', async (original) => ({
  ...(await original<object>()), // the real useT, for the shell's text
  installGlobalErrorHandlers: record('installGlobalErrorHandlers'),
  useLocale: () => ({ locale: 'en' }),
  PlatformProvider: (p: { shell: Record<string, unknown>; children: unknown }) => {
    shellProps = p.shell
    return p.children
  },
}))
const routerNavigate = vi.fn()
vi.mock('../../src/app/routes/App', async () => {
  const { useEffect } = await import('react')
  return {
    default: function App({ basename, onRouter, notices, unread, llmUpdates, push, onBannerAction, remotes, sidebar }: { basename?: string; onRouter?: (n: typeof routerNavigate) => void; notices?: unknown; unread?: unknown; llmUpdates?: unknown; push?: unknown; onBannerAction?: (banner: string, action: string) => void; remotes?: ReadonlySet<string>; sidebar?: unknown }) {
      useEffect(() => onRouter?.(routerNavigate), [onRouter])
      appNotices = notices as typeof appNotices
      appUnread = unread as typeof appUnread
      appLlm = llmUpdates as typeof appLlm
      appPush = push
      appBannerAction = onBannerAction
      appRemotes = remotes
      appSidebar = sidebar
      return <main>app at {basename ?? '(root)'}</main>
    },
  }
})
vi.mock('../../src/infrastructure/api/iam', () => ({
  workspaceResolver: { resolve: (i: string) => resolve(i) },
  sessionContextSource: { load: () => loadContext() },
  loadSessionContextOnce: () => loadContext(),
  workspaceStatusSource: { tenant: (id: string) => loadTenant(id), seatUsage: (id: string) => loadSeats(id) },
}))
const startOperator = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../src/infrastructure/api/usage', () => ({ tokenQuotaSource: { tokenQuota: (...a: unknown[]) => loadQuota(...a) } }))
vi.mock('../../src/infrastructure/stream/llmEvents', () => ({ llmEventSource: { open: (o: unknown) => llmOpen(o) } }))
vi.mock('../../src/infrastructure/api/notifications', () => ({ unreadCountSource: { unreadCount: () => loadUnread() } }))
const pushUnsubscribe = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../src/infrastructure/push/webPush', () => ({
  webPushBrowser: { supported: () => true, permission: () => 'granted', subscribe: vi.fn(), unsubscribe: pushUnsubscribe },
}))
vi.mock('../../src/app/bootstrap/operator', () => ({ startOperator }))
const welcomeSeen = { value: false }
const keepSharedTheme = vi.hoisted(() => vi.fn())
vi.mock('../../src/infrastructure/storage/sharedTheme', () => ({ keepSharedTheme }))
vi.mock('../../src/infrastructure/storage/upgradeWelcome', () => ({
  upgradeWelcomeStorage: { seen: () => welcomeSeen.value, markSeen: () => void (welcomeSeen.value = true) },
}))

const { bootstrap } = await import('../../src/app/bootstrap/bootstrap')
const { resetScreen } = await import('../../src/app/layouts/screen')

async function typeEmail(email: string) {
  const u = userEvent.setup()
  await u.type(await screen.findByRole('textbox', { name: /work email or workspace name/i }), email)
  await u.click(screen.getByRole('button', { name: /^continue$/i }))
}

beforeEach(() => {
  calls.length = 0
  i18nOptions.length = 0
  navigator = undefined
  duringI18n = undefined
  subscriber = undefined
  shellProps = {}
  document.body.innerHTML = '<div id="app"></div>'
  window.history.replaceState({}, '', '/')
  initResult = { status: 'authenticated', user, workspace: acme, expiresAt: Date.now() + 60_000 }
  loadContext.mockResolvedValue({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
  loadTenant.mockResolvedValue({ name: 'Acme', status: 'active' })
  for (const k of Object.keys(flagValues)) delete flagValues[k]
  appPush = undefined
  appBannerAction = undefined
  metricPoints.length = 0
  appLlm = undefined
  loadUnread.mockRejectedValue(new Error('notification-api is not served here'))
  loadQuota.mockRejectedValue(new Error('TENANT_NOT_METERED'))
  loadSeats.mockResolvedValue({ activeUsers: 1, pendingInvitations: 0, licensedSeats: 10 })
  granted.clear()
  welcomeSeen.value = false
  appNotices = undefined
  appRemotes = undefined
  killed.clear()
  chooseWorkspace.mockResolvedValue(undefined)
  isWrongWorkspace.mockReturnValue(false)
  loadManifest.mockResolvedValue({})
  loadRuntimeConfig.mockResolvedValue(cfg)
  initializeCore.mockImplementation(() => {})
})

afterEach(() => {
  // The page goes: a sign-out stops that test's boot and removes its focus listeners (the focus refresh),
  // so a later test's focus events reach only its own bootstrap.
  if (subscriber) act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' } as SessionState))
  vi.useRealTimers()
  act(() => resetScreen())
  vi.clearAllMocks()
})

describe('bootstrap, operator deployment', () => {
  it('hands over to startOperator after the identity provider has settled: no workspace, no P-35', async () => {
    const operatorCfg = { ...cfg, auth: { ...cfg.auth, operatorRealm: 'bcbp-platform' } }
    loadRuntimeConfig.mockResolvedValue(operatorCfg)
    initResult = { status: 'anonymous', reason: 'none' }
    await act(() => bootstrap())
    expect(startOperator).toHaveBeenCalledWith({ cfg: operatorCfg, idp, session: initResult })
    expect(chooseWorkspace).not.toHaveBeenCalled()
    expect(loadContext).not.toHaveBeenCalled()
    expect(resolve).not.toHaveBeenCalled()
    expect(calls).not.toContain('rememberWorkspace')
  })

  it('a tenant deployment (no operatorRealm) never starts it', async () => {
    await act(() => bootstrap())
    expect(startOperator).not.toHaveBeenCalled()
  })
})

describe('bootstrap, signed in', () => {
  it('initialises the platform in order and renders the app under /t/<slug>', async () => {
    await act(() => bootstrap())
    expect(calls).toEqual([
      'installTrustedTypesPolicy',
      'loadRuntimeConfig',
      'initializeCore',
      'setRuntimeConfig',
      'initializeTracing',
      'initializeLogging',
      'initializeMetrics',
      'installGlobalErrorHandlers',
      'startWebVitals',
      'setFlagProvider',
      // The shell's text, loaded before any screen can show (the sign-in screens come before initializeI18n).
      'registerNamespace',
      'setLocale',
      'createOidcProvider',
      'initializeAuth',
      'setTokenSource',
      'setAuthorizer',
      'setAuthzSubject',
      'setFlagProvider',
      'rememberWorkspace',
      'initializeI18n',
      'loadManifest',
      'startVersionPolling',
      // StrictMode runs the router bridge's effect twice in development; registering again replaces it.
      'registerNavigator',
      'registerNavigator',
    ])
    expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
    expect(shellProps).toMatchObject({ user, workspace: acme, context: { slug: 'acme' }, locale: 'en' })
  })

  it("negotiates the locale from the session context's IAM locale", async () => {
    loadContext.mockResolvedValue({ tenantId: 't-1', slug: 'acme', roles: ['member'], locale: 'ar' })
    await act(() => bootstrap())
    expect(i18nOptions[0]!.detect!()).toBe('ar')
  })

  it("registers the router as the SDK's navigator, inside the /t/<slug> basename", async () => {
    await act(() => bootstrap())
    navigator!('dashboard', '/t/acme/dashboard/members?tab=1')
    expect(routerNavigate).toHaveBeenCalledWith('/dashboard/members?tab=1', {})
  })

  it('renders from the root with deny-all when the session context is unavailable', async () => {
    loadContext.mockRejectedValue(new Error('403'))
    const subjects: unknown[] = []
    sdk.setAuthzSubject = (s) => subjects.push(s)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await act(() => bootstrap())
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    delete sdk.setAuthzSubject
    expect(logger.warn).toHaveBeenCalledWith('session context unavailable', { error: expect.any(Error) })
    // A 403-like answer is final: not asked again (no retry), deny-all for the page's life.
    expect(loadContext).toHaveBeenCalledOnce()
    expect(subjects).toEqual([undefined])
    expect(calls).not.toContain('rememberWorkspace')
    expect(screen.getByRole('main')).toHaveTextContent('app at (root)')
  })

  it('retries a transient session-context failure in the background and applies it when it answers', async () => {
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
      .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
      .mockResolvedValue({ tenantId: 't-1', slug: 'acme', roles: ['tenant_owner'] })
    const subjects: unknown[] = []
    sdk.setAuthzSubject = (s) => subjects.push(s)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(shellProps).toMatchObject({ context: undefined })
    await act(() => vi.advanceTimersByTimeAsync(1_000 + 2_000))
    await act(() => started)
    delete sdk.setAuthzSubject
    expect(logger.warn).toHaveBeenCalledWith('session context unavailable', { error: expect.any(NetworkError), attempt: 1 })
    expect(subjects).toEqual([undefined, { roles: ['tenant_owner'], tenantId: 't-1' }])
    expect(calls).toContain('rememberWorkspace')
    expect(shellProps).toMatchObject({ context: { roles: ['tenant_owner'] } })
    // The app mounted at the root; the late context moved the URL under /t/acme/, so the router
    // is rebuilt with that basename and the navigator follows it.
    expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
    navigator!('dashboard', '/t/acme/dashboard/members')
    expect(routerNavigate).toHaveBeenLastCalledWith('/dashboard/members', {})
  })

  it('keeps the router when a late context leaves the URL where it was', async () => {
    window.history.replaceState({}, '', '/t/acme/dashboard')
    loadContext.mockRejectedValueOnce(new NetworkError(false, 'req-1')).mockResolvedValue({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    await act(() => started)
    expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
  })

  it('unmounts the app when a background retry is refused after an expiry, and keeps "Session ended" on top', async () => {
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
      .mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByRole('main')).toBeInTheDocument()
    act(() => subscriber!({ status: 'expired', idle: false } as SessionState))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    await act(() => started)
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog', { name: 'Your access is paused' })).not.toBeInTheDocument()
    // No second ask once stopped.
    expect(loadContext).toHaveBeenCalledTimes(2)
  })

  it('applies nothing from a late background retry once the session expired', async () => {
    loadContext.mockRejectedValueOnce(new NetworkError(false, 'req-1')).mockResolvedValue({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(0))
    act(() => subscriber!({ status: 'expired', idle: false } as SessionState))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    await act(() => started)
    expect(calls).not.toContain('rememberWorkspace')
    expect(loadTenant).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
  })

  it('sets no banners when the session expires while P-1 loads', async () => {
    let answer!: (v: unknown) => void
    loadTenant.mockReturnValue(new Promise((r) => (answer = r)))
    await act(() => bootstrap())
    act(() => subscriber!({ status: 'expired', idle: false } as SessionState))
    await act(async () => answer({ name: 'Acme', status: 'past_due' }))
    expect(appNotices?.get()).toEqual({ banners: [] })
  })

  it('stops the retries on a sign-out', async () => {
    loadContext.mockRejectedValue(new NetworkError(false, 'req-1'))
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(0))
    act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' }))
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    await act(() => started)
    expect(loadContext).toHaveBeenCalledOnce()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })

  it('never mounts the app when the user signs out (another tab) while it boots', async () => {
    loadContext.mockImplementation(async () => {
      subscriber!({ status: 'anonymous', reason: 'signed-out' })
      return { tenantId: 't-1', slug: 'acme', roles: ['member'] }
    })
    await act(() => bootstrap())
    expect(calls).not.toContain('loadManifest')
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'You are signed out' })).toBeInTheDocument()
  })

  it('stops before the manifest when the user signs out during i18n', async () => {
    duringI18n = () => subscriber!({ status: 'anonymous', reason: 'signed-out' })
    await act(() => bootstrap())
    expect(calls).not.toContain('loadManifest')
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })

  it('stops before version polling when the user signs out during the manifest load', async () => {
    loadManifest.mockImplementation(async () => {
      subscriber!({ status: 'anonymous', reason: 'signed-out' })
      return {}
    })
    await act(() => bootstrap())
    expect(calls).not.toContain('startVersionPolling')
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })

  it('logs a manifest failure and still renders', async () => {
    loadManifest.mockRejectedValue(new Error('404'))
    await act(() => bootstrap())
    expect(logger.error).toHaveBeenCalledWith('manifest load failed', { error: expect.any(Error) })
    expect(screen.getByRole('main')).toBeInTheDocument()
    // No remote can load: the sidebar links to none.
    expect(appRemotes).toEqual(new Set())
  })

  it("drops a remote from the sidebar when a late context's tenant flags switch it off", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const entry = { entry: '/remotes/x/remoteEntry.js', version: '1.0.0', ownerDomain: 'portal' }
    loadManifest.mockResolvedValue({ dashboard: entry, tenders: entry })
    // The tenant's flags come with the context (sessionContextFlagProvider), here once the retry answers.
    loadContext.mockRejectedValueOnce(new NetworkError(false, 'req-1')).mockImplementation(async () => {
      killed.add('tenders')
      return { tenantId: 't-1', slug: 'acme', roles: ['member'] }
    })
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(appRemotes).toEqual(new Set(['dashboard', 'tenders']))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    await act(() => started)
    expect(appRemotes).toEqual(new Set(['dashboard']))
  })

  it("gives App the SDK storage for the sidebar's collapsed state", async () => {
    const { sidebarPreferenceStorage } = await import('../../src/infrastructure/storage/sidebarPreference')
    await act(() => bootstrap())
    expect(appSidebar).toBe(sidebarPreferenceStorage)
  })

  it("gives the sidebar the manifest's remotes, less those switched off (killSwitch or remote.<name>.disabled)", async () => {
    const entry = { entry: '/remotes/x/remoteEntry.js', version: '1.0.0', ownerDomain: 'portal' }
    loadManifest.mockResolvedValue({ dashboard: entry, tenders: entry, admin: entry })
    killed.add('tenders')
    await act(() => bootstrap())
    expect(appRemotes).toEqual(new Set(['dashboard', 'admin']))
  })

  it('wires sign-out and workspace switching into the shell context', async () => {
    await act(() => bootstrap())
    const shell = shellProps as {
      signOut: (o?: { global?: boolean }) => Promise<void>
      switchWorkspace: (id: string) => Promise<void>
    }
    await shell.signOut({ global: false })
    expect(idp.logout).toHaveBeenCalledWith({ global: false })

    resolve.mockResolvedValueOnce(acme)
    await shell.switchWorkspace(' Acme ')
    // Cleaned up as the sign-in box's input is.
    expect(resolve).toHaveBeenLastCalledWith('acme')
    expect(idp.switchWorkspace).toHaveBeenCalledWith(acme, {})

    resolve.mockResolvedValueOnce(undefined)
    await act(() => shell.switchWorkspace('nope'))
    expect(screen.getByRole('alertdialog', { name: 'Workspace not found' })).toBeInTheDocument()
  })

  it("a remote's switch asks for credentials for a trial nothing can check, and rejects when PUB-1 can't answer", async () => {
    await act(() => bootstrap())
    const shell = shellProps as { switchWorkspace: (id: string) => Promise<void> }
    const unchecked: Workspace = { realm: 'trial', trial: true }
    resolve.mockResolvedValueOnce(unchecked)
    await shell.switchWorkspace('invitee@acme.com')
    expect(idp.switchWorkspace).toHaveBeenLastCalledWith(unchecked, { prompt: 'login' })
    // Unreachable or rate-limited: the remote gets the error to offer a retry, not "not found".
    resolve.mockRejectedValueOnce(new NetworkError(true, 'req-1'))
    await expect(shell.switchWorkspace('acme')).rejects.toBeInstanceOf(NetworkError)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    // A pasted workspace URL gives its slug, as in the sign-in box.
    resolve.mockResolvedValueOnce(acme)
    await shell.switchWorkspace('https://app.example.com/t/acme/dashboard')
    expect(resolve).toHaveBeenLastCalledWith('acme')
    // An identifier that names no workspace never reaches PUB-1.
    resolve.mockClear()
    await act(() => shell.switchWorkspace('   '))
    expect(resolve).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog', { name: 'Workspace not found' })).toBeInTheDocument()
  })

  it('shows the session-ended dialog and signs in again through the email screen', async () => {
    await act(() => bootstrap())
    act(() => subscriber!({ status: 'expired', serverEnded: false, idle: true }))
    expect(screen.getByText(/period of inactivity/)).toBeInTheDocument()
    // No login without a click after an expiry.
    expect(signInAgain).not.toHaveBeenCalled()
    expect(idp.login).not.toHaveBeenCalled()
    resolve.mockResolvedValue(acme)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }))
    await typeEmail('ada@acme.com')
    await waitFor(() => expect(signInAgain).toHaveBeenCalledOnce())
  })

  it("signs in again after an expiry with credentials for a trial workspace nothing can check (signInAgain's prompt, SDK alpha.9)", async () => {
    let given: { idp: unknown; prompt?: (w: Workspace) => 'login' | undefined } | undefined
    signInAgain.mockImplementationOnce(async (o) => void (given = o as unknown as typeof given))
    await act(() => bootstrap())
    act(() => subscriber!({ status: 'expired', serverEnded: false, idle: false }))
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(given).toBeDefined())
    // The provider itself, no wrapper: the SDK applies the prompt to the workspace it chooses.
    expect(given!.idp).toBe(idp)
    expect(given!.prompt!({ realm: 'trial', trial: true })).toBe('login')
    expect(given!.prompt!({ realm: 'trial', trial: true, slug: 'beta' })).toBeUndefined()
    expect(given!.prompt!({ realm: 'trial', trial: true, tenantIdHint: 't-1' })).toBeUndefined()
    expect(given!.prompt!(acme)).toBeUndefined()
  })

  it('unmounts the app on sign-out and signs back in on click', async () => {
    await act(() => bootstrap())
    act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' }))
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
    // "Sign in" opens the shell's login page, never Keycloak directly.
    resolve.mockResolvedValue(acme)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }))
    expect(idp.login).not.toHaveBeenCalled()
    await typeEmail('ada@acme.com')
    await waitFor(() =>
      expect(idp.login).toHaveBeenCalledWith({ workspace: acme, loginHint: 'ada@acme.com' }),
    )
  })

  it('after a sign-out, a workspace name typed on the login page signs in with no login_hint', async () => {
    await act(() => bootstrap())
    act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' }))
    resolve.mockResolvedValue(acme)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }))
    await typeEmail('acme')
    await waitFor(() => expect(idp.login).toHaveBeenCalledWith({ workspace: acme }))
  })

  it('keeps one theme for every remote once signed in', async () => {
    await act(() => bootstrap())
    expect(keepSharedTheme).toHaveBeenCalledOnce()
  })

  it('ignores other session changes', async () => {
    await act(() => bootstrap())
    act(() => subscriber!({ status: 'anonymous', reason: 'none' }))
    expect(screen.getByRole('main')).toBeInTheDocument()
  })

  it("a remote's switch never covers \"Session ended\": nothing after an expiry, even one during PUB-1", async () => {
    await act(() => bootstrap())
    const shell = shellProps as { switchWorkspace: (id: string) => Promise<void> }
    let answer!: (w: Workspace | undefined) => void
    resolve.mockImplementationOnce(() => new Promise<Workspace | undefined>((r) => (answer = r)))
    const switching = shell.switchWorkspace('globex')
    act(() => subscriber!({ status: 'expired', serverEnded: false, idle: false } as SessionState))
    await act(async () => {
      answer(undefined)
      await switching
    })
    expect(screen.queryByRole('alertdialog', { name: 'Workspace not found' })).not.toBeInTheDocument()
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
    // Once stopped, a switch asks PUB-1 nothing and moves nowhere.
    resolve.mockClear()
    await act(() => shell.switchWorkspace('acme'))
    expect(resolve).not.toHaveBeenCalled()
    expect(idp.switchWorkspace).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
  })

  it('never renders the app when IAM refuses the workspace (A6/A8), and caches nothing', async () => {
    loadContext.mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'TENANT_TRIAL_EXPIRED' })))
    await act(() => bootstrap())
    expect(screen.getByRole('alertdialog', { name: 'Your trial has ended' })).toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
    expect(loadContext).toHaveBeenCalledOnce()
    expect(calls).not.toContain('rememberWorkspace')
    expect(calls).not.toContain('loadManifest')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign out' }))
    expect(idp.logout).toHaveBeenCalledOnce()
  })

  it('asks once more after a membership refusal, and renders the app when the second answer is a context', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    loadContext.mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'DENY_MEMBER_SUSPENDED' })))
    const booted = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByRole('status')).toHaveTextContent('Loading your workspace…')
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await act(() => booted)
    expect(screen.queryByText('Loading your workspace…')).not.toBeInTheDocument()
    expect(loadContext).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
  })

  it('shows the screen when a membership refusal holds on the second ask', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    loadContext.mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
    const booted = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await act(() => booted)
    expect(screen.getByRole('alertdialog', { name: 'Your access is paused' })).toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })

  it('stops when the user signs out during the second ask', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    loadContext.mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
    const booted = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(0))
    act(() => subscriber?.({ status: 'anonymous', reason: 'signed-out' } as SessionState))
    await act(() => booted)
    expect(screen.queryByRole('alertdialog', { name: 'Your access is paused' })).not.toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })

  it('replaces the deny-all app with the screen when a background retry answers with a workspace state', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
      .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'TENANT_TRIAL_EXPIRED' })))
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByRole('main')).toHaveTextContent('app at (root)')
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    await act(() => started)
    expect(screen.getByRole('alertdialog', { name: 'Your trial has ended' })).toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })

  it('asks a membership refusal from a background retry once more, and keeps the app when the context then comes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
      .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'DENY_MEMBER_SUSPENDED' })))
      .mockResolvedValue({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await act(() => started)
    expect(loadContext).toHaveBeenCalledTimes(3)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
  })

  it('keeps the deny-all app when that second ask fails otherwise', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
      .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
      .mockRejectedValueOnce(new Error('500'))
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(6_000))
    await act(() => started)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveTextContent('app at (root)')
  })

  it('replaces the app with "Your access is paused" when that refusal holds on the second ask', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
      .mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(6_000))
    await act(() => started)
    expect(screen.getByRole('alertdialog', { name: 'Your access is paused' })).toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })

  it('keeps the permissions notice for a refusal that is not a workspace state', async () => {
    loadContext.mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'INSUFFICIENT_ROLE' })))
    await act(() => bootstrap())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveTextContent('app at (root)')
  })

  describe('a trial session with a slug (SDK alpha.7: the shared trial realm)', () => {
    const trial: Workspace = { realm: 'trial', trial: true, slug: 'acme' }
    beforeEach(() => {
      initResult = { status: 'authenticated', user, workspace: trial, expiresAt: Date.now() + 60_000 }
    })

    it("shows the wrong-workspace screen when P-35's slug is another tenant's, and caches nothing", async () => {
      loadContext.mockResolvedValue({ tenantId: 't-2', slug: 'globex', roles: ['member'] })
      await act(() => bootstrap())
      expect(screen.getByRole('alertdialog', { name: /different workspace/ })).toBeInTheDocument()
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
      expect(calls).not.toContain('rememberWorkspace')
      expect(calls).not.toContain('setAuthzSubject')
      expect(window.location.pathname).toBe('/')
    })

    it('keeps the refusal screen when the session then expires: "Session ended" would sign in to the same session', async () => {
      loadContext.mockResolvedValue({ tenantId: 't-2', slug: 'globex', roles: ['member'] })
      await act(() => bootstrap())
      act(() => subscriber!({ status: 'expired', serverEnded: true, idle: false } as SessionState))
      expect(screen.getByRole('alertdialog', { name: /different workspace/ })).toBeInTheDocument()
      expect(screen.queryByRole('alertdialog', { name: 'Session ended' })).not.toBeInTheDocument()
      // A sign-out still shows its own screen.
      act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' }))
      expect(screen.getByRole('dialog', { name: 'You are signed out' })).toBeInTheDocument()
    })

    it('renders the app when the slugs match', async () => {
      await act(() => bootstrap())
      expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
    })

    it('waits for a transient P-35 failure to be retried before anything mounts', async () => {
      loadContext.mockRejectedValueOnce(new NetworkError(false, 'req-1')).mockResolvedValue({ tenantId: 't-2', slug: 'globex', roles: ['member'] })
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
      // Words only while it waits: never a blank page, nothing of the session.
      expect(screen.getByRole('status')).toHaveTextContent('Loading your workspace…')
      await act(() => vi.advanceTimersByTimeAsync(1_000))
      await act(() => started)
      expect(screen.getByRole('alertdialog', { name: /different workspace/ })).toBeInTheDocument()
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
    })

    it('renders the app when the retried P-35 matches', async () => {
      loadContext.mockRejectedValueOnce(new NetworkError(false, 'req-1'))
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(1_000))
      await act(() => started)
      expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
    })

    it('shows "We couldn\'t load your workspace" when P-35 never loads, and reloads on Try again', async () => {
      loadContext.mockRejectedValue(new NetworkError(false, 'req-1'))
      const reload = vi.fn()
      vi.stubGlobal('location', { ...window.location, pathname: '/', reload })
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(1_000 + 2_000 + 4_000))
      await act(() => started)
      vi.useRealTimers()
      expect(loadContext).toHaveBeenCalledTimes(4)
      expect(screen.getByRole('alertdialog', { name: "We couldn't load your workspace" })).toBeInTheDocument()
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
      expect(calls).not.toContain('rememberWorkspace')
      const u = userEvent.setup()
      await u.click(screen.getByRole('button', { name: 'Try again' }))
      expect(reload).toHaveBeenCalledOnce()
      vi.unstubAllGlobals()
      // A reload may fail the same way: the user can also leave a possibly foreign session.
      await u.click(screen.getByRole('button', { name: 'Sign out' }))
      expect(idp.logout).toHaveBeenCalledOnce()
      await u.click(screen.getByRole('button', { name: 'Switch workspace' }))
      expect(await screen.findByRole('textbox', { name: /work email or workspace name/i })).toBeInTheDocument()
    })

    it('retries every failure that is not a workspace state (offline, 404, 500) before that screen', async () => {
      loadContext.mockRejectedValue(new Error('404'))
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(1_000 + 2_000 + 4_000))
      await act(() => started)
      expect(loadContext).toHaveBeenCalledTimes(4)
      expect(screen.getByRole('alertdialog', { name: "We couldn't load your workspace" })).toBeInTheDocument()
    })

    it('renders the app when a retry after a final-looking failure answers', async () => {
      loadContext.mockRejectedValueOnce(new NetworkError(true, 'req-1'))
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(1_000))
      await act(() => started)
      expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
    })

    it('shows the workspace state a retry answers with (A6/A8)', async () => {
      loadContext
        .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
        .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'TENANT_TRIAL_EXPIRED' })))
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(1_000))
      await act(() => started)
      expect(screen.getByRole('alertdialog', { name: 'Your trial has ended' })).toBeInTheDocument()
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
    })

    it('asks a membership refusal on a retry once more, and renders the app when it then answers', async () => {
      loadContext
        .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
        .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(1_000))
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      await act(() => vi.advanceTimersByTimeAsync(5_000))
      await act(() => started)
      expect(loadContext).toHaveBeenCalledTimes(3)
      expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
    })

    it('retries when that second ask fails otherwise, as the first load would, and renders the app when it answers', async () => {
      loadContext
        .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
        .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
        .mockRejectedValueOnce(new Error('503'))
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(7_000))
      await act(() => started)
      expect(loadContext).toHaveBeenCalledTimes(4)
      expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
    })

    it('shows "We couldn\'t load your workspace" when the retries after that second ask fail too', async () => {
      loadContext
        .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
        .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
        .mockRejectedValue(new Error('500'))
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(13_000))
      await act(() => started)
      expect(loadContext).toHaveBeenCalledTimes(6)
      expect(screen.getByRole('alertdialog', { name: "We couldn't load your workspace" })).toBeInTheDocument()
    })

    it('shows the refusal when a retry after that second ask is refused again: asked twice, it is final', async () => {
      const suspended = await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' }))
      loadContext
        .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
        .mockRejectedValueOnce(suspended)
        .mockRejectedValueOnce(new Error('503'))
        .mockRejectedValueOnce(suspended)
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(7_000))
      await act(() => started)
      expect(loadContext).toHaveBeenCalledTimes(4)
      expect(screen.getByRole('alertdialog', { name: 'Your access is paused' })).toBeInTheDocument()
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
    })

    it('stops when the session expires during the retries after that second ask', async () => {
      loadContext
        .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
        .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
        .mockRejectedValueOnce(new Error('503'))
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(6_000))
      act(() => subscriber!({ status: 'expired', serverEnded: false, idle: false } as SessionState))
      await act(() => vi.advanceTimersByTimeAsync(7_000))
      await act(() => started)
      expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
    })

    it('shows nothing when the user signs out during the second ask', async () => {
      loadContext
        .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
        .mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(1_000))
      act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' }))
      await act(() => vi.advanceTimersByTimeAsync(5_000))
      await act(() => started)
      expect(screen.queryByRole('alertdialog', { name: 'Your access is paused' })).not.toBeInTheDocument()
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
    })

    it('keeps "Session ended" when the session expires during the retries', async () => {
      loadContext.mockRejectedValueOnce(new NetworkError(false, 'req-1')).mockResolvedValue({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(0))
      act(() => subscriber!({ status: 'expired', idle: false } as SessionState))
      await act(() => vi.advanceTimersByTimeAsync(1_000))
      await act(() => started)
      expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
      expect(calls).not.toContain('rememberWorkspace')
    })

    it('shows nothing when the user signs out during the retries', async () => {
      loadContext.mockRejectedValue(new NetworkError(false, 'req-1'))
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const started = bootstrap()
      await act(() => vi.advanceTimersByTimeAsync(0))
      act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' }))
      await act(() => vi.advanceTimersByTimeAsync(10_000))
      await act(() => started)
      expect(screen.queryByRole('alertdialog', { name: "We couldn't load your workspace" })).not.toBeInTheDocument()
      expect(screen.queryByRole('main')).not.toBeInTheDocument()
    })
  })

  it('never renders the app for a login in the wrong workspace', async () => {
    isWrongWorkspace.mockReturnValue(true)
    await act(() => bootstrap())
    expect(screen.getByRole('alertdialog', { name: /different workspace/ })).toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
    expect(calls).not.toContain('loadManifest')
  })
})

describe('bootstrap, the session-context refresh on focus', () => {
  const MINUTE = 60_000
  const focus = () => act(() => void window.dispatchEvent(new Event('focus')))
  const later = (ms: number) => vi.setSystemTime(Date.now() + ms)
  /** Lets the refresh's awaits settle. */
  const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
  let subjects: unknown[]

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearInterval', 'Date'] })
    subjects = []
    sdk.setAuthzSubject = (s) => subjects.push(s)
  })
  afterEach(() => {
    delete sdk.setAuthzSubject
  })

  it('asks P-35 again on focus at most once a minute, and applies a changed context', async () => {
    await act(() => bootstrap())
    expect(loadContext).toHaveBeenCalledOnce()
    later(30_000)
    focus()
    await settle()
    expect(loadContext).toHaveBeenCalledOnce()
    loadContext.mockResolvedValue({ tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] })
    later(MINUTE)
    focus()
    focus() // a second event while the first runs is dropped
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(2)
    expect(subjects.at(-1)).toEqual({ roles: ['member', 'tenant_admin'], tenantId: 't-1' })
    expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
    // Within the minute after: nothing.
    focus()
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(2)
  })

  it('changes nothing when the context is the same', async () => {
    await act(() => bootstrap())
    const applied = subjects.length
    later(MINUTE)
    focus()
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(2)
    expect(subjects).toHaveLength(applied)
  })

  it('asks again when the tab becomes visible, not when it is hidden', async () => {
    await act(() => bootstrap())
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    later(MINUTE)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await settle()
    expect(loadContext).toHaveBeenCalledOnce()
    visibility.mockReturnValue('visible')
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(2)
    visibility.mockRestore()
  })

  it('keeps the context the page has when the refresh fails, and tries again on a later focus', async () => {
    await act(() => bootstrap())
    const applied = subjects.length
    loadContext.mockRejectedValueOnce(new NetworkError(false, 'req-1'))
    later(MINUTE)
    focus()
    await settle()
    expect(logger.warn).toHaveBeenCalledWith('session context refresh failed', { error: expect.any(NetworkError) })
    expect(subjects).toHaveLength(applied)
    expect(screen.getByRole('main')).toBeInTheDocument()
    later(MINUTE)
    focus()
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(3)
  })

  it('replaces the app with the screen when IAM now refuses the workspace (A6/A8)', async () => {
    await act(() => bootstrap())
    loadContext.mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'TENANT_TRIAL_EXPIRED' })))
    later(MINUTE)
    focus()
    await settle()
    expect(screen.getByRole('alertdialog', { name: 'Your trial has ended' })).toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
    // Refused: no more refreshes.
    later(MINUTE)
    focus()
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(2)
  })

  it('asks a membership refusal once more after 5 s, and keeps the app when the context then comes', async () => {
    await act(() => bootstrap())
    loadContext.mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
    later(MINUTE)
    focus()
    await settle()
    expect(screen.getByRole('main')).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(loadContext).toHaveBeenCalledTimes(3)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toBeInTheDocument()
  })

  it('keeps the context when the second ask of a membership refusal fails otherwise', async () => {
    await act(() => bootstrap())
    loadContext
      .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
      .mockRejectedValueOnce(new Error('500'))
    later(MINUTE)
    focus()
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(logger.warn).toHaveBeenCalledWith('session context refresh failed', { error: expect.any(Error) })
    expect(screen.getByRole('main')).toBeInTheDocument()
  })

  it("never rebinds the page: a context for another workspace shows the wrong-workspace screen", async () => {
    await act(() => bootstrap())
    loadContext.mockResolvedValue({ tenantId: 't-2', slug: 'globex', roles: ['member'] })
    later(MINUTE)
    focus()
    await settle()
    expect(screen.getByRole('alertdialog', { name: 'You signed in to a different workspace' })).toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })

  it('does nothing after the session expired: "Session ended" stays', async () => {
    await act(() => bootstrap())
    act(() => subscriber!({ status: 'expired', idle: false } as SessionState))
    later(MINUTE)
    focus()
    await settle()
    expect(loadContext).toHaveBeenCalledOnce()
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
  })

  it('applies nothing that answers after the session expired', async () => {
    await act(() => bootstrap())
    const applied = subjects.length
    let answer!: (c: unknown) => void
    loadContext.mockImplementationOnce(() => new Promise((r) => (answer = r)))
    later(MINUTE)
    focus()
    act(() => subscriber!({ status: 'expired', idle: false } as SessionState))
    answer({ tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] })
    await settle()
    expect(subjects).toHaveLength(applied)
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
  })

  it('stops when the user signs out during the second ask of a membership refusal', async () => {
    await act(() => bootstrap())
    loadContext.mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
    later(MINUTE)
    focus()
    await settle()
    act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' } as SessionState))
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(logger.warn).not.toHaveBeenCalledWith('session context refresh failed', expect.anything())
    expect(screen.queryByRole('alertdialog', { name: 'Your access is paused' })).not.toBeInTheDocument()
  })

  it('a deny-all page gets its permissions on a later focus (a P-35 answer that is never retried in the background)', async () => {
    loadContext.mockRejectedValueOnce(new Error('403'))
    await act(() => bootstrap())
    expect(subjects).toEqual([undefined])
    later(MINUTE)
    focus()
    await settle()
    expect(subjects.at(-1)).toEqual({ roles: ['member'], tenantId: 't-1' })
    expect(calls).toContain('rememberWorkspace')
    expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
  })

  it('a trial page without a slug (an invitation email) takes the slug P-35 names', async () => {
    initResult = { status: 'authenticated', user, workspace: { realm: 'trial', trial: true }, expiresAt: Date.now() + 60_000 }
    loadContext.mockRejectedValueOnce(new Error('403'))
    await act(() => bootstrap())
    loadContext.mockResolvedValue({ tenantId: 't-9', slug: 'beta', roles: ['member'] })
    later(MINUTE)
    focus()
    await settle()
    expect(subjects.at(-1)).toEqual({ roles: ['member'], tenantId: 't-9' })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('keeps the page when a P-35 body has no slug: nothing to compare (LLD §4.2)', async () => {
    await act(() => bootstrap())
    loadContext.mockResolvedValue({ tenantId: 't-1', roles: ['member', 'tenant_admin'] })
    later(MINUTE)
    focus()
    await settle()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(subjects.at(-1)).toEqual({ roles: ['member', 'tenant_admin'], tenantId: 't-1' })
  })

  it('a refusal that answers after an expiry unmounts the app, and "Session ended" stays on top', async () => {
    await act(() => bootstrap())
    let reject!: (e: unknown) => void
    loadContext.mockImplementationOnce(() => new Promise((_, r) => (reject = r)))
    later(MINUTE)
    focus()
    act(() => subscriber!({ status: 'expired', idle: false } as SessionState))
    reject(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'TENANT_SUSPENDED' })))
    await settle()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
    expect(loadContext).toHaveBeenCalledTimes(2) // not asked again
  })

  it('a failure that answers after an expiry is dropped: no warning, the page as it is under "Session ended"', async () => {
    await act(() => bootstrap())
    let reject!: (e: unknown) => void
    loadContext.mockImplementationOnce(() => new Promise((_, r) => (reject = r)))
    later(MINUTE)
    focus()
    act(() => subscriber!({ status: 'expired', idle: false } as SessionState))
    reject(new NetworkError(false, 'req-1'))
    await settle()
    expect(logger.warn).not.toHaveBeenCalledWith('session context refresh failed', expect.anything())
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
  })

  it('a refusal confirmed after an expiry (the second ask) unmounts the app too', async () => {
    await act(() => bootstrap())
    loadContext.mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
    later(MINUTE)
    focus()
    await settle()
    act(() => subscriber!({ status: 'expired', idle: false } as SessionState))
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
  })

  it('ends the background retry once a refresh applied a context: its older answer never overwrites it', async () => {
    let answer!: (c: unknown) => void
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1')) // the first load: retried in the background
      .mockImplementationOnce(() => new Promise((r) => (answer = r))) // the retry's request, slow
      .mockResolvedValueOnce({ tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] }) // the refresh
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(loadContext).toHaveBeenCalledTimes(2)
    later(MINUTE)
    focus()
    await settle()
    expect(subjects.at(-1)).toEqual({ roles: ['member', 'tenant_admin'], tenantId: 't-1' })
    // The retry's request was sent before the role change: its answer is dropped, and nothing is asked again.
    answer({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    await act(() => started)
    expect(subjects.at(-1)).toEqual({ roles: ['member', 'tenant_admin'], tenantId: 't-1' })
    expect(loadContext).toHaveBeenCalledTimes(3)
  })

  it("ends the background retry's second ask of a membership refusal once a refresh applied a context", async () => {
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
      .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'MEMBER_SUSPENDED' })))
      .mockResolvedValueOnce({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(1_000)) // the retry meets the refusal and waits 5 s to ask again
    later(MINUTE)
    focus()
    await settle()
    expect(subjects.at(-1)).toEqual({ roles: ['member'], tenantId: 't-1' })
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await act(() => started)
    expect(loadContext).toHaveBeenCalledTimes(3) // the second ask never went out
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveTextContent('app at /t/acme')
  })

  it('keeps the page when P-35 sends slug null for this tenant (a paid workspace)', async () => {
    await act(() => bootstrap())
    loadContext.mockResolvedValue({ tenantId: 't-1', slug: null, roles: ['member', 'tenant_admin'] })
    later(MINUTE)
    focus()
    await settle()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(subjects.at(-1)).toEqual({ roles: ['member', 'tenant_admin'], tenantId: 't-1' })
  })

  it('shows the wrong-workspace screen for another tenant even without a slug', async () => {
    await act(() => bootstrap())
    loadContext.mockResolvedValue({ tenantId: 't-2', roles: ['member'] })
    later(MINUTE)
    focus()
    await settle()
    expect(screen.getByRole('alertdialog', { name: 'You signed in to a different workspace' })).toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })

  it('a trial with a slug: a refresh without that slug shows the wrong-workspace screen, as the first load would', async () => {
    initResult = { status: 'authenticated', user, workspace: { realm: 'trial', trial: true, slug: 'beta' }, expiresAt: Date.now() + 60_000 }
    loadContext.mockResolvedValue({ tenantId: 't-9', slug: 'beta', roles: ['member'] })
    await act(() => bootstrap())
    expect(screen.getByRole('main')).toBeInTheDocument()
    loadContext.mockResolvedValue({ tenantId: 't-9', roles: ['member', 'tenant_admin'] })
    later(MINUTE)
    focus()
    await settle()
    expect(screen.getByRole('alertdialog', { name: 'You signed in to a different workspace' })).toBeInTheDocument()
  })

  it('a refresh answer older than one the background retry applied is dropped', async () => {
    let refreshAnswer!: (c: unknown) => void
    let retryAnswer!: (c: unknown) => void
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1')) // the first load: retried in the background
      .mockRejectedValueOnce(new NetworkError(false, 'req-2')) // the retry's first attempt (after 1 s)
      .mockImplementationOnce(() => new Promise((r) => (refreshAnswer = r))) // the refresh, sent first
      .mockImplementationOnce(() => new Promise((r) => (retryAnswer = r))) // the retry's second attempt, sent later
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    later(MINUTE)
    focus()
    await settle()
    await act(() => vi.advanceTimersByTimeAsync(2_000))
    expect(loadContext).toHaveBeenCalledTimes(4)
    // The later request answers first, with the role change; the earlier one answers last, without it.
    retryAnswer({ tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] })
    await settle()
    refreshAnswer({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    await act(() => started)
    expect(subjects.at(-1)).toEqual({ roles: ['member', 'tenant_admin'], tenantId: 't-1' })
  })

  it('a refusal the refresh shows ends the background retry: no more P-35 requests', async () => {
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1'))
      .mockRejectedValueOnce(new NetworkError(false, 'req-2')) // the retry's first attempt; it backs off 2 s
      .mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'TENANT_TRIAL_EXPIRED' })))
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    later(MINUTE)
    focus()
    await settle()
    expect(screen.getByRole('alertdialog', { name: 'Your trial has ended' })).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    await act(() => started)
    expect(loadContext).toHaveBeenCalledTimes(3)
  })

  it('stops listening after a sign-out', async () => {
    const removed = vi.spyOn(window, 'removeEventListener')
    await act(() => bootstrap())
    act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' } as SessionState))
    expect(removed).toHaveBeenCalledWith('focus', expect.any(Function))
    later(MINUTE)
    focus()
    await settle()
    expect(loadContext).toHaveBeenCalledOnce()
    removed.mockRestore()
  })

  it('a refusal that comes back after a sign-out leaves the signed-out screen alone', async () => {
    await act(() => bootstrap())
    let reject!: (e: unknown) => void
    loadContext.mockImplementationOnce(() => new Promise((_, r) => (reject = r)))
    later(MINUTE)
    focus()
    act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' } as SessionState))
    reject(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'TENANT_SUSPENDED' })))
    await settle()
    expect(screen.getByRole('heading', { name: 'You are signed out' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /unavailable/i })).not.toBeInTheDocument()
  })
})

describe("bootstrap, refreshContext (a remote's useRefreshSessionContext, SDK alpha.10)", () => {
  const MINUTE = 60_000
  const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
  const refresh = () => (shellProps as { refreshContext: () => Promise<boolean> }).refreshContext()
  let subjects: unknown[]

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearInterval', 'Date'] })
    subjects = []
    sdk.setAuthzSubject = (s) => subjects.push(s)
  })
  afterEach(() => {
    delete sdk.setAuthzSubject
  })

  it('loads P-35 at once (no minute floor), applies a changed context and resolves true', async () => {
    await act(() => bootstrap())
    loadContext.mockResolvedValue({ tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] })
    let applied: boolean | undefined
    await act(async () => void (applied = await refresh()))
    expect(applied).toBe(true)
    expect(loadContext).toHaveBeenCalledTimes(2)
    expect(subjects.at(-1)).toEqual({ roles: ['member', 'tenant_admin'], tenantId: 't-1' })
  })

  it('resolves false when nothing changed, and when the load fails (the context is kept)', async () => {
    await act(() => bootstrap())
    const applied = subjects.length
    await expect(act(() => refresh())).resolves.toBe(false)
    loadContext.mockRejectedValueOnce(new NetworkError(false, 'req-1'))
    await expect(act(() => refresh())).resolves.toBe(false)
    expect(logger.warn).toHaveBeenCalledWith('session context refresh failed', { error: expect.any(NetworkError) })
    expect(subjects).toHaveLength(applied)
    expect(screen.getByRole('main')).toBeInTheDocument()
  })

  it('resolves false and shows the screen when IAM refuses the workspace', async () => {
    await act(() => bootstrap())
    loadContext.mockRejectedValueOnce(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'TENANT_TRIAL_EXPIRED' })))
    await expect(act(() => refresh())).resolves.toBe(false)
    expect(screen.getByRole('alertdialog', { name: 'Your trial has ended' })).toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
    // Refused: a later call asks nothing.
    await expect(act(() => refresh())).resolves.toBe(false)
    expect(loadContext).toHaveBeenCalledTimes(2)
  })

  it('shows the wrong-workspace screen for another tenant', async () => {
    await act(() => bootstrap())
    loadContext.mockResolvedValueOnce({ tenantId: 't-2', slug: 'globex', roles: ['member'] })
    await expect(act(() => refresh())).resolves.toBe(false)
    expect(screen.getByRole('alertdialog', { name: 'You signed in to a different workspace' })).toBeInTheDocument()
  })

  it('asks nothing after a sign-out', async () => {
    await act(() => bootstrap())
    act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' } as SessionState))
    await expect(refresh()).resolves.toBe(false)
    expect(loadContext).toHaveBeenCalledOnce()
  })

  it('waits for a focus refresh in flight, then loads afresh: that one may predate the change', async () => {
    await act(() => bootstrap())
    let focusAnswer!: (c: unknown) => void
    loadContext
      .mockImplementationOnce(() => new Promise((r) => (focusAnswer = r)))
      .mockResolvedValueOnce({ tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] })
    vi.setSystemTime(Date.now() + MINUTE)
    act(() => void window.dispatchEvent(new Event('focus')))
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(2)
    let applied: boolean | undefined
    const pending = refresh().then((a) => (applied = a))
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(2) // still waiting for the focus refresh
    focusAnswer({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
    await act(() => pending)
    expect(loadContext).toHaveBeenCalledTimes(3)
    expect(applied).toBe(true)
    expect(subjects.at(-1)).toEqual({ roles: ['member', 'tenant_admin'], tenantId: 't-1' })
  })

  it('a focus while its load runs asks nothing more, even past the minute', async () => {
    await act(() => bootstrap())
    let remoteAnswer!: (c: unknown) => void
    loadContext.mockImplementationOnce(() => new Promise((r) => (remoteAnswer = r)))
    const pending = refresh()
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(2)
    vi.setSystemTime(Date.now() + MINUTE)
    act(() => void window.dispatchEvent(new Event('focus')))
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(2)
    remoteAnswer({ tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] })
    await expect(act(() => pending)).resolves.toBe(true)
  })

  it('resolves true when a focus refresh it waited for applied the change, though its own load finds nothing new', async () => {
    await act(() => bootstrap())
    const promoted = { tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] }
    let focusAnswer!: (c: unknown) => void
    loadContext.mockImplementationOnce(() => new Promise((r) => (focusAnswer = r))).mockResolvedValueOnce({ ...promoted })
    vi.setSystemTime(Date.now() + MINUTE)
    act(() => void window.dispatchEvent(new Event('focus')))
    await settle()
    const pending = refresh()
    focusAnswer({ ...promoted })
    await expect(act(() => pending)).resolves.toBe(true)
    expect(loadContext).toHaveBeenCalledTimes(3)
  })

  it('resolves true when a newer background-retry answer applied the change and its own older answer is dropped', async () => {
    let ownAnswer!: (c: unknown) => void
    let retryAnswer!: (c: unknown) => void
    loadContext
      .mockRejectedValueOnce(new NetworkError(false, 'req-1')) // the first load: retried in the background
      .mockRejectedValueOnce(new NetworkError(false, 'req-2')) // the retry's first attempt (after 1 s)
      .mockImplementationOnce(() => new Promise((r) => (ownAnswer = r))) // the remote's load
      .mockImplementationOnce(() => new Promise((r) => (retryAnswer = r))) // the retry's second attempt, sent later
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    const pending = refresh()
    await act(() => vi.advanceTimersByTimeAsync(2_000))
    expect(loadContext).toHaveBeenCalledTimes(4)
    retryAnswer({ tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] })
    await settle()
    ownAnswer({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
    await expect(act(() => pending)).resolves.toBe(true)
    await act(() => started)
    expect(subjects.at(-1)).toEqual({ roles: ['member', 'tenant_admin'], tenantId: 't-1' })
  })

  it('never rejects: a step that throws after the load is logged, and a call waiting on it still resolves', async () => {
    await act(() => bootstrap())
    loadContext.mockResolvedValue({ tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] })
    const boom = new Error('apply failed')
    sdk.setAuthzSubject = () => {
      throw boom
    }
    const first = refresh()
    const waiting = refresh()
    await expect(act(() => first)).resolves.toBe(false)
    expect(logger.warn).toHaveBeenCalledWith('session context refresh failed', { error: boom })
    // The waiting call is not handed the first one's error: it loads afresh and resolves (the store took the
    // new context before the step that threw, so it reports the change).
    await expect(act(() => waiting)).resolves.toEqual(expect.any(Boolean))
  })

  it('two calls at once load one after the other, never in parallel', async () => {
    await act(() => bootstrap())
    let first!: (c: unknown) => void
    loadContext
      .mockImplementationOnce(() => new Promise((r) => (first = r)))
      .mockResolvedValueOnce({ tenantId: 't-1', slug: 'acme', roles: ['member', 'tenant_admin'] })
    const a = refresh()
    const b = refresh()
    await settle()
    expect(loadContext).toHaveBeenCalledTimes(2) // the second waits
    first({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
    await expect(act(() => a)).resolves.toBe(false)
    await expect(act(() => b)).resolves.toBe(true)
    expect(loadContext).toHaveBeenCalledTimes(3)
  })

  it('a sign-out while it waits for a focus refresh ends it without a load', async () => {
    await act(() => bootstrap())
    let focusAnswer!: (c: unknown) => void
    loadContext.mockImplementationOnce(() => new Promise((r) => (focusAnswer = r)))
    vi.setSystemTime(Date.now() + MINUTE)
    act(() => void window.dispatchEvent(new Event('focus')))
    await settle()
    const pending = refresh()
    act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' } as SessionState))
    focusAnswer({ tenantId: 't-1', slug: 'acme', roles: ['member'] })
    await expect(act(() => pending)).resolves.toBe(false)
    expect(loadContext).toHaveBeenCalledTimes(2)
  })
})

describe('bootstrap, the environment from runtime.json (SDK alpha.6)', () => {
  const environmentOf = () => (initializeCore.mock.calls.at(-1)?.[0] as { environment: string }).environment

  it("identifies the page with the deployed runtime.json's environment, so one build serves every environment", async () => {
    loadRuntimeConfig.mockResolvedValue({ ...cfg, environment: 'staging' } as typeof cfg)
    await act(() => bootstrap())
    expect(environmentOf()).toBe('staging')
    expect(initializeCore).toHaveBeenCalledWith(expect.objectContaining({ serviceName: 'web-shell', domain: 'portal' }))
  })

  it('falls back to the build-time environment while a runtime.json has no environment key', async () => {
    await act(() => bootstrap())
    expect(environmentOf()).toBe('test') // vitest.config.ts __ENVIRONMENT__
  })

  it('without a config, identifies with the build-time environment so the failure is still reported', async () => {
    loadRuntimeConfig.mockRejectedValue(new Error('config 404'))
    await expect(bootstrap()).rejects.toThrow('config 404')
    expect(environmentOf()).toBe('test')
    expect(logger.error).toHaveBeenCalledWith('the app could not start', { error: expect.any(Error) })
  })
})

describe('bootstrap, start-up failure', () => {
  it('reports a failure as an essential error on the default /otel, then rethrows for the unavailable page', async () => {
    loadRuntimeConfig.mockRejectedValue(new Error('config 404'))
    await expect(bootstrap()).rejects.toThrow('config 404')
    expect(calls).toContain('initializeLogging')
    expect(logger.error).toHaveBeenCalledWith('the app could not start', { error: expect.any(Error) })
  })

  it("reports to the runtime config's collector once the config is loaded", async () => {
    const otlp: unknown[] = []
    sdk.initializeLogging = (o) => otlp.push((o as { otlpBaseUrl: string }).otlpBaseUrl)
    idp.init.mockRejectedValueOnce(new Error('idp down'))
    loadRuntimeConfig.mockResolvedValue({ ...cfg, telemetry: { ...cfg.telemetry, otlpBaseUrl: 'https://collector.example/otel' } })
    await expect(bootstrap()).rejects.toThrow('idp down')
    delete sdk.initializeLogging
    expect(otlp).toEqual(['https://collector.example/otel', 'https://collector.example/otel'])
    expect(logger.error).toHaveBeenCalledWith('the app could not start', { error: expect.any(Error) })
  })

  it('does not report without core (no identity), and a failing report never hides the error', async () => {
    const browser = vi.fn()
    vi.stubGlobal('reportError', browser)
    initializeCore.mockImplementation(() => {
      throw new Error('core')
    })
    await expect(bootstrap()).rejects.toThrow('core')
    expect(logger.error).not.toHaveBeenCalled()
    // The SDK cannot log without an identity, and the shell does not write to the console: the browser's own error report.
    expect(browser).toHaveBeenCalledWith(expect.objectContaining({ message: 'core' }))

    initializeCore.mockImplementation(() => {})
    loadRuntimeConfig.mockRejectedValue(new Error('config 404'))
    logger.error.mockImplementationOnce(() => {
      throw new Error('logger')
    })
    await expect(bootstrap()).rejects.toThrow('config 404')
    // With an identity the SDK reports it (even when that report fails): never the browser's report as well.
    expect(browser).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })

  it('survives a browser without reportError, and one whose reportError throws', async () => {
    initializeCore.mockImplementation(() => {
      throw new Error('core')
    })
    vi.stubGlobal('reportError', undefined)
    await expect(bootstrap()).rejects.toThrow('core')
    vi.stubGlobal('reportError', () => {
      throw new Error('report')
    })
    await expect(bootstrap()).rejects.toThrow('core')
    vi.unstubAllGlobals()
  })
})

describe('bootstrap, signed out', () => {
  it('asks for the email when no workspace is known, then logs in with it as the hint', async () => {
    initResult = { status: 'anonymous', reason: 'none' }
    resolve.mockResolvedValue(acme)
    void bootstrap()
    await typeEmail('ada@acme.com')
    await waitFor(() =>
      expect(idp.login).toHaveBeenCalledWith({ workspace: acme, loginHint: 'ada@acme.com' }),
    )
  })

  it('goes straight to Keycloak for a known workspace, with the remembered email', async () => {
    initResult = { status: 'anonymous', reason: 'none' }
    chooseWorkspace.mockResolvedValue(acme)
    localStorage.setItem('bcbp.rememberEmail', 'true')
    localStorage.setItem('bcbp.loginEmail', 'ada@acme.com')
    await bootstrap()
    expect(idp.login).toHaveBeenCalledWith({ workspace: acme, loginHint: 'ada@acme.com' })
  })

  it('never sends a remembered workspace name as the login hint (only an email is one)', async () => {
    initResult = { status: 'anonymous', reason: 'none' }
    chooseWorkspace.mockResolvedValue(acme)
    localStorage.setItem('bcbp.rememberEmail', 'true')
    localStorage.setItem('bcbp.loginEmail', 'acme')
    await bootstrap()
    expect(idp.login).toHaveBeenCalledWith({ workspace: acme })
  })

  it('retries the workspace a failed silent sign-in named, without a hint', async () => {
    initResult = { status: 'anonymous', reason: 'login-required', workspace: acme }
    window.history.replaceState({}, '', '/t/acme/dashboard?x=1')
    await bootstrap()
    expect(chooseWorkspace).not.toHaveBeenCalled()
    expect(idp.login).toHaveBeenCalledWith({ workspace: acme })
  })

  it('asks for the email under /t/<slug> when PUB-1 no longer knows the workspace the silent sign-in tried', async () => {
    initResult = { status: 'anonymous', reason: 'login-required' }
    chooseWorkspace.mockResolvedValue({ realm: 'tenant-other', trial: false, slug: 'other' })
    window.history.replaceState({}, '', '/t/gone/dashboard')
    resolve.mockResolvedValue(acme)
    void bootstrap()
    await typeEmail('ada@acme.com')
    await waitFor(() => expect(idp.login).toHaveBeenCalledWith({ workspace: acme, loginHint: 'ada@acme.com' }))
    expect(chooseWorkspace).not.toHaveBeenCalled()
  })

  it('asks for the email in that case with no slug in the URL too, never another cached workspace', async () => {
    initResult = { status: 'anonymous', reason: 'login-required' }
    chooseWorkspace.mockResolvedValue({ realm: 'tenant-other', trial: false, slug: 'other' })
    resolve.mockResolvedValue(acme)
    void bootstrap()
    await typeEmail('ada@acme.com')
    await waitFor(() => expect(idp.login).toHaveBeenCalledWith({ workspace: acme, loginHint: 'ada@acme.com' }))
    expect(chooseWorkspace).not.toHaveBeenCalled()
  })

  it.each([
    ['neither a slug nor a tenant id hint: credentials', { realm: 'trial', trial: true }, { prompt: 'login' }],
    ['a tenant id hint: as usual', { realm: 'trial', trial: true, tenantIdHint: 't-9' }, {}],
  ])('signs in to a trial workspace with %s', async (_name, workspace, extra) => {
    initResult = { status: 'anonymous', reason: 'none' }
    resolve.mockResolvedValue(workspace as Workspace)
    void bootstrap()
    await typeEmail('ada@acme.com')
    await waitFor(() => expect(idp.login).toHaveBeenCalledWith({ workspace, loginHint: 'ada@acme.com', ...extra }))
  })

  it('waits for a click after a logout', async () => {
    initResult = { status: 'anonymous', reason: 'signed-out' }
    chooseWorkspace.mockResolvedValue(acme)
    await act(() => bootstrap())
    expect(idp.login).not.toHaveBeenCalled()
    resolve.mockResolvedValue(acme)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }))
    expect(idp.login).not.toHaveBeenCalled() // the login page, not a redirect
    await typeEmail('ada@acme.com')
    await waitFor(() => expect(idp.login).toHaveBeenCalledOnce())
  })

  it('asks the user to fix the device clock', async () => {
    initResult = { status: 'anonymous', reason: 'device-clock' }
    chooseWorkspace.mockResolvedValue(acme)
    await act(() => bootstrap())
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(idp.login).toHaveBeenCalledOnce())
  })
})

describe('bootstrap, the bell\'s unread count (notification-api)', () => {
  it('asks for the count once the context is known and gives the app a live value', async () => {
    loadUnread.mockResolvedValue(4)
    await act(() => bootstrap())
    await waitFor(() => expect(appUnread?.get()).toBe(4))
    expect(loadUnread).toHaveBeenCalledTimes(1)
  })

  it('offers Web Push only where the environment has a VAPID public key', async () => {
    await act(() => bootstrap())
    expect(appPush).toBeUndefined()
    cleanup()
    flagValues['push.vapidPublicKey'] = 'BKEY'
    document.body.innerHTML = '<div id="app"></div>'
    await act(() => bootstrap())
    expect(appPush).toMatchObject({ state: expect.any(Function), enable: expect.any(Function), disable: expect.any(Function) })
  })

  it("drops the browser's push subscription when the session ends outside the shell's own Sign out (expiry, another tab)", async () => {
    flagValues['push.vapidPublicKey'] = 'BKEY'
    await act(() => bootstrap())
    pushUnsubscribe.mockClear()
    act(() => subscriber?.({ status: 'expired', idle: true } as SessionState))
    await waitFor(() => expect(pushUnsubscribe).toHaveBeenCalledTimes(1))
    act(() => subscriber?.({ status: 'anonymous', reason: 'signed-out' } as SessionState))
    await waitFor(() => expect(pushUnsubscribe).toHaveBeenCalledTimes(2))
  })

  it('stops asking for the unread count once the session expired', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      loadUnread.mockResolvedValue(1)
      await act(() => bootstrap())
      await vi.waitFor(() => expect(loadUnread).toHaveBeenCalledTimes(1))
      act(() => subscriber?.({ status: 'expired', idle: true } as SessionState))
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(loadUnread).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does nothing about push when the environment has no VAPID key', async () => {
    await act(() => bootstrap())
    pushUnsubscribe.mockClear()
    act(() => subscriber?.({ status: 'expired', idle: true } as SessionState))
    expect(pushUnsubscribe).not.toHaveBeenCalled()
  })

  it('keeps the count unknown when notification-api fails', async () => {
    await act(() => bootstrap())
    await waitFor(() => expect(loadUnread).toHaveBeenCalled())
    expect(appUnread?.get()).toBeUndefined()
  })
})

describe("bootstrap, the shell's own metrics (Enterprise Platform Observability Standard, Tier 3)", () => {
  const points = (name: string) => metricPoints.filter((p) => p.name === name)
  const labels = (name: string) => points(name).map((p) => p.labels)

  it('records how long the page took to draw the app, once, as "rendered"', async () => {
    await act(() => bootstrap())
    expect(points('portal_web_shell_ready_seconds')).toEqual([{ name: 'portal_web_shell_ready_seconds', v: expect.any(Number), labels: { outcome: 'rendered' } }])
    expect(points('portal_web_shell_workspace_refusals_total')).toEqual([])
  })

  it('counts a workspace refusal by its reason, and records the page as "refused", never "rendered"', async () => {
    loadContext.mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'TENANT_TRIAL_EXPIRED' })))
    await act(() => bootstrap())
    expect(labels('portal_web_shell_workspace_refusals_total')).toEqual([{ reason: 'trial_expired' }])
    expect(labels('portal_web_shell_ready_seconds')).toEqual([{ outcome: 'refused' }])
  })

  it('counts each way a refusal can arrive: a suspended member, and a workspace that could not be checked', async () => {
    loadContext.mockRejectedValue(await parseProblemResponse(mockProblem(PlatformProblemTypes.Forbidden, { errorCode: 'TENANT_SUSPENDED' })))
    await act(() => bootstrap())
    expect(labels('portal_web_shell_workspace_refusals_total')).toEqual([{ reason: 'tenant_unavailable' }])
  })

  it('counts no failed API call (the SDK\'s platform_web_http_client_failures_total does, by route): a failing P-35, P-1, P-27, UM-T1 or unread count adds no point of the shell\'s', async () => {
    granted.add('manage:members')
    loadTenant.mockRejectedValue(new Error('P-1 down'))
    loadSeats.mockRejectedValue(new Error('P-27 down'))
    await act(() => bootstrap())
    await waitFor(() => expect(loadQuota).toHaveBeenCalled())
    await waitFor(() => expect(loadUnread).toHaveBeenCalled())
    expect(new Set(metricPoints.map((p) => p.name))).toEqual(new Set(['portal_web_shell_ready_seconds']))
  })

  it('counts what the user does with Web Push in the bell, by outcome, and not the shell\'s own removals', async () => {
    flagValues['push.vapidPublicKey'] = 'BKEY'
    await act(() => bootstrap())
    const push = appPush as { enable(): Promise<unknown>; disable(): Promise<unknown> }
    await push.disable()
    await push.enable().catch(() => undefined)
    expect(labels('portal_web_shell_push_operations_total')).toEqual([
      { operation: 'disable', outcome: 'ok' },
      { operation: 'enable', outcome: 'failed' },
    ])
    pushUnsubscribe.mockClear()
    act(() => subscriber?.({ status: 'expired', idle: true } as SessionState))
    await waitFor(() => expect(pushUnsubscribe).toHaveBeenCalled())
    expect(points('portal_web_shell_push_operations_total')).toHaveLength(2)
  })

  it('hands the app the count for a banner action', async () => {
    await act(() => bootstrap())
    appBannerAction?.('past_due', 'update_payment')
    expect(points('portal_web_shell_banner_actions_total')).toEqual([{ name: 'portal_web_shell_banner_actions_total', v: 1, labels: { banner: 'past_due', action: 'update_payment' } }])
  })
})

describe("bootstrap, the bell's AI updates (LLM spec H1, Workflow Stream Gateway)", () => {
  const { frames } = llmFixtures
  type Opened = { names: string[]; signal: AbortSignal; onFrame(f: { name: string; data: string }): void; onError(e: unknown, willRetry: boolean): void }
  const opened = () => llmOpen.mock.lastCall![0] as Opened

  it('opens nothing unless the environment switches it on (shell.llmNotifications, off when absent)', async () => {
    await act(() => bootstrap())
    await waitFor(() => expect(loadUnread).toHaveBeenCalled())
    expect(llmOpen).not.toHaveBeenCalled()
    expect(appLlm?.get()).toEqual([])
  })

  it('opens the stream once the context is known, and gives the app each update as a frame arrives', async () => {
    flagValues['shell.llmNotifications'] = true
    await act(() => bootstrap())
    await waitFor(() => expect(llmOpen).toHaveBeenCalledTimes(1))
    expect(opened().names).toContain('llm.GenerationCompleted')
    act(() => opened().onFrame({ name: 'llm.GenerationFailed', data: frames.failed() }))
    expect(appLlm?.get().map((u) => u.kind)).toEqual(['failed'])
  })

  it('logs a frame it ignores by name, never its content, and a stream failure once while it retries', async () => {
    flagValues['shell.llmNotifications'] = true
    await act(() => bootstrap())
    await waitFor(() => expect(llmOpen).toHaveBeenCalled())
    act(() => opened().onFrame({ name: 'llm.GenerationFailed', data: '{"secret":"x"' }))
    expect(logger.warn).toHaveBeenCalledWith('a gateway frame was ignored', { event: 'llm.GenerationFailed' })
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('secret')
    const down = new Error('gateway down')
    opened().onError(down, true)
    opened().onError(down, true)
    expect(logger.warn.mock.calls.filter((c) => c[0] === 'AI updates unavailable')).toHaveLength(1)
    // the end of the stream (a refusal) is always said
    opened().onError(down, false)
    expect(logger.warn.mock.calls.filter((c) => c[0] === 'AI updates unavailable')).toHaveLength(2)
  })

  it('ends the stream with the session (an expiry)', async () => {
    flagValues['shell.llmNotifications'] = true
    await act(() => bootstrap())
    await waitFor(() => expect(llmOpen).toHaveBeenCalled())
    const { signal } = opened()
    expect(signal.aborted).toBe(false)
    act(() => subscriber?.({ status: 'expired', idle: true } as SessionState))
    expect(signal.aborted).toBe(true)
  })
})

describe('bootstrap, workspace banners (IAM P-1, P-27) and the upgrade welcome (A5)', () => {
  const DAY = 86_400_000
  const notices = () => appNotices?.get()

  it("loads P-1 for the context's tenant after render, and gives a member the trial banner (no P-27)", async () => {
    loadTenant.mockResolvedValue({ name: 'Acme', status: 'trial', trialEndsAt: new Date(Date.now() + 3 * DAY + 60_000).toISOString() })
    await act(() => bootstrap())
    await waitFor(() => expect(notices()).toEqual({ banners: [{ kind: 'trial', days: 3 }], workspaceName: 'Acme' }))
    expect(loadTenant).toHaveBeenCalledWith('t-1')
    expect(loadSeats).not.toHaveBeenCalled()
  })

  describe('the LLM token quota banner (Usage & Metering UM-T1, Commercial spec WS-COM-8)', () => {
    const banners = () => (notices() as { banners: { kind: string; state?: string; percent?: number }[] } | undefined)?.banners ?? []
    const quotaBanner = () => banners().find((b) => b.kind === 'quota')

    it('asks for an owner after P-1 and P-27, and shows the warning with the share used', async () => {
      granted.add('manage:members').add('manage:tenant-settings')
      loadQuota.mockResolvedValue({ status: 'warning', used: 85, limit: 100 })
      await act(() => bootstrap())
      await waitFor(() => expect(quotaBanner()).toEqual({ kind: 'quota', state: 'warning', percent: 85 }))
      expect(loadQuota).toHaveBeenCalledWith('t-1', expect.any(AbortSignal))
    })

    it('asks for a tenant admin too, and shows "reached"', async () => {
      granted.add('manage:members')
      loadQuota.mockResolvedValue({ status: 'exceeded', used: 100, limit: 100 })
      await act(() => bootstrap())
      await waitFor(() => expect(quotaBanner()).toEqual({ kind: 'quota', state: 'exceeded' }))
    })

    it('does not ask for a member (the service refuses them), and shows no banner', async () => {
      loadQuota.mockResolvedValue({ status: 'exceeded' })
      await act(() => bootstrap())
      await waitFor(() => expect(notices()).toBeDefined())
      expect(loadQuota).not.toHaveBeenCalled()
      expect(quotaBanner()).toBeUndefined()
    })

    it('shows nothing and says so once when the meter cannot be read (not metered yet, the service down)', async () => {
      granted.add('manage:members')
      loadTenant.mockResolvedValue({ name: 'Acme', status: 'past_due' })
      granted.add('manage:tenant-settings')
      await act(() => bootstrap())
      await waitFor(() => expect(loadQuota).toHaveBeenCalled())
      await waitFor(() => expect(banners().map((b) => b.kind)).toEqual(['past-due']))
      expect(logger.warn.mock.calls.filter((c) => c[0] === 'token quota unavailable')).toHaveLength(1)
    })

    it('asks again when the window gets the focus back, after 5 minutes and not before, and follows the new answer', async () => {
      granted.add('manage:members')
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        loadQuota.mockResolvedValue({ status: 'warning', used: 80, limit: 100 })
        await act(() => bootstrap())
        await waitFor(() => expect(quotaBanner()).toMatchObject({ state: 'warning' }))
        loadQuota.mockResolvedValue({ status: 'exceeded' })
        vi.setSystemTime(Date.now() + 4 * 60_000)
        act(() => void window.dispatchEvent(new Event('focus')))
        expect(loadQuota).toHaveBeenCalledTimes(1)
        vi.setSystemTime(Date.now() + 61_000)
        act(() => void window.dispatchEvent(new Event('focus')))
        await waitFor(() => expect(quotaBanner()).toEqual({ kind: 'quota', state: 'exceeded' }))
        expect(loadQuota).toHaveBeenCalledTimes(2)
        // The tab becoming visible counts too, once the gap has passed again.
        vi.setSystemTime(Date.now() + 5 * 60_000)
        act(() => void document.dispatchEvent(new Event('visibilitychange')))
        await waitFor(() => expect(loadQuota).toHaveBeenCalledTimes(3))
      } finally {
        vi.useRealTimers()
      }
    })

    it('stops asking once the session expired', async () => {
      granted.add('manage:members')
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        loadQuota.mockResolvedValue({ status: 'ok' })
        await act(() => bootstrap())
        await waitFor(() => expect(loadQuota).toHaveBeenCalledTimes(1))
        act(() => subscriber?.({ status: 'expired', idle: true } as SessionState))
        vi.setSystemTime(Date.now() + 10 * 60_000)
        act(() => void window.dispatchEvent(new Event('focus')))
        expect(loadQuota).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    })
  })

  it('asks P-27 for an owner, and shows "all seats used", the payment problem and the read-only grace date', async () => {
    granted.add('manage:members').add('manage:tenant-settings')
    loadTenant.mockResolvedValue({ name: 'Acme', status: 'past_due' })
    loadSeats.mockResolvedValue({ activeUsers: 9, pendingInvitations: 1, licensedSeats: 10 })
    await act(() => bootstrap())
    await waitFor(() => expect(notices()?.banners).toEqual([{ kind: 'past-due' }, { kind: 'seats-full', seats: 10 }]))
    expect(loadSeats).toHaveBeenCalledWith('t-1')

    loadTenant.mockResolvedValue({ name: 'Acme', status: 'cancelled', readOnlyUntil: '2026-12-24T10:00:00Z' })
    act(() => resetScreen())
    await act(() => bootstrap())
    await waitFor(() => expect(notices()?.readOnlyUntil).toBe('2026-12-24T10:00:00Z'))
  })

  it('logs a failure and shows no banner', async () => {
    loadTenant.mockRejectedValue(new Error('403'))
    await act(() => bootstrap())
    await waitFor(() => expect(logger.warn).toHaveBeenCalledWith('workspace status unavailable', { error: expect.any(Error), what: 'tenant' }))
    expect(notices()).toEqual({ banners: [] })
  })

  it('logs an unexpected failure of the load itself and keeps the app', async () => {
    loadTenant.mockImplementation(() => {
      throw new Error('bug')
    })
    await act(() => bootstrap())
    await waitFor(() => expect(logger.warn).toHaveBeenCalledWith('workspace status unavailable', { error: expect.any(Error) }))
    expect(screen.getByRole('main')).toBeInTheDocument()
  })

  it('welcomes the user once on this device after the trial converted (A5)', async () => {
    loadTenant.mockResolvedValue({ name: 'Acme', status: 'active', trialEndsAt: '2026-01-01T00:00:00Z', subscriptionStartedAt: new Date(Date.now() - DAY).toISOString() })
    await act(() => bootstrap())
    const dialog = await screen.findByRole('dialog', { name: 'Welcome to your upgraded workspace' })
    expect(dialog).toHaveTextContent('Acme is now on a paid plan.')
    expect(dialog).not.toHaveTextContent(/error/i)
    // Seen once shown: another screen may replace it before Continue.
    expect(welcomeSeen.value).toBe(true)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // Seen: the next page load does not show it again.
    await act(() => bootstrap())
    await waitFor(() => expect(loadTenant).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('works the trial days out again every hour while the page is open, until a sign-out or an expiry', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(Date.parse('2026-11-24T12:00:00Z'))
    loadTenant.mockResolvedValue({ name: 'Acme', status: 'trial', trialEndsAt: '2026-11-25T12:30:00Z' })
    await act(() => bootstrap())
    await waitFor(() => expect(notices()).toEqual({ banners: [{ kind: 'trial', days: 1 }], workspaceName: 'Acme' }))
    await act(() => vi.advanceTimersByTimeAsync(3_600_000))
    expect(notices()).toEqual({ banners: [{ kind: 'trial', days: 0 }], workspaceName: 'Acme' })
    // An expiry stops it.
    act(() => subscriber!({ status: 'expired', idle: false } as SessionState))
    await act(() => vi.advanceTimersByTimeAsync(2 * 86_400_000))
    expect(notices()).toEqual({ banners: [{ kind: 'trial', days: 0 }], workspaceName: 'Acme' })
  })

  it('stops working the banners out on a sign-out', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(Date.parse('2026-11-24T12:00:00Z'))
    loadTenant.mockResolvedValue({ name: 'Acme', status: 'trial', trialEndsAt: '2026-11-25T12:30:00Z' })
    await act(() => bootstrap())
    await waitFor(() => expect(notices()).toEqual({ banners: [{ kind: 'trial', days: 1 }], workspaceName: 'Acme' }))
    act(() => subscriber!({ status: 'anonymous', reason: 'signed-out' }))
    await act(() => vi.advanceTimersByTimeAsync(2 * 86_400_000))
    expect(notices()).toEqual({ banners: [{ kind: 'trial', days: 1 }], workspaceName: 'Acme' })
  })

  it('loads the banners when a late session context arrives', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    loadContext.mockRejectedValueOnce(new NetworkError(false, 'req-1'))
    const started = bootstrap()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(loadTenant).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    await act(() => started)
    expect(loadTenant).toHaveBeenCalledOnce()
  })

  it('sets nothing, and logs nothing, when the user signs out while P-1 loads', async () => {
    let reject: (e: unknown) => void = () => {}
    loadTenant.mockReturnValue(new Promise((_r, j) => (reject = j)))
    await act(() => bootstrap())
    act(() => subscriber?.({ status: 'anonymous', reason: 'signed-out' } as SessionState))
    // The ApiClient rejects an aborted request: not a failure worth a warning.
    await act(async () => reject(new Error('aborted')))
    expect(notices()).toEqual({ banners: [] })
    expect(logger.warn).not.toHaveBeenCalledWith('workspace status unavailable', expect.anything())
  })

  const upgraded = () => ({ name: 'Acme', status: 'active', trialEndsAt: '2026-01-01T00:00:00Z', subscriptionStartedAt: new Date(Date.now() - DAY).toISOString() })

  it('never covers "Session ended" with the welcome when the session expires while P-1 loads', async () => {
    let answer: (t: unknown) => void = () => {}
    loadTenant.mockReturnValue(new Promise((r) => (answer = r)))
    await act(() => bootstrap())
    act(() => subscriber?.({ status: 'expired', idle: true } as SessionState))
    await act(async () => answer(upgraded()))
    expect(screen.getByRole('alertdialog', { name: 'Session ended' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Welcome to your upgraded workspace' })).not.toBeInTheDocument()
    expect(welcomeSeen.value).toBe(false)
  })

  it('never covers another screen with the welcome', async () => {
    let answer: (t: unknown) => void = () => {}
    loadTenant.mockReturnValue(new Promise((r) => (answer = r)))
    resolve.mockResolvedValue(undefined)
    await act(() => bootstrap())
    await act(() => (shellProps.switchWorkspace as (id: string) => Promise<void>)('nowhere'))
    await act(async () => answer(upgraded()))
    expect(screen.getByRole('alertdialog', { name: 'Workspace not found' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Welcome to your upgraded workspace' })).not.toBeInTheDocument()
  })
})
