// The operator deployment end to end in-process (as shell.test.tsx does for the tenant shell): the real
// bootstrap, `startOperator`, `OperatorApp` and the real SDK against a FakeNetwork and a FakeKeycloak. The
// runtime config names `auth.operatorRealm`, so the page is the operator one. Stubbed seams are the same as
// shell.test.tsx: the remote's entry script (a stand-in `operator` remote built on the SDK's hooks), the
// redirect (`location.assign`), the sign-out form POST, and react-dom's createRoot (unmounted between loads).
import { createElement, type ComponentType } from 'react'
import type { Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeBroadcastChannel, FakeKeycloak, IDP } from '../fixtures/keycloak'
import { FakeNetwork } from '../fixtures/network'

const roots = vi.hoisted(() => [] as Root[])
vi.mock('react-dom/client', async (importOriginal) => {
  const m = await importOriginal<typeof import('react-dom/client')>()
  return {
    ...m,
    createRoot: (container: Element | DocumentFragment, o?: Parameters<typeof m.createRoot>[1]) => {
      const root = m.createRoot(container, o)
      roots.push(root)
      return root
    },
  }
})

const ORIGIN = window.location.origin
const RUNTIME_KEY = Symbol.for('@bcbp-solutions-fzc-llc/frontend-sdk')
const ENTRY = '/remotes/operator/1.0.0/remoteEntry.js'
const CONTAINER = '__platform_mfe_operator'
const REALM = 'bcbp-platform'
const OP_CLIENT = 'platform-web'

const tenantConfig = (() => {
  const c = JSON.parse(readFileSync(join(import.meta.dirname, '../../public/config/runtime.json'), 'utf8'))
  return { ...c, auth: { ...c.auth, idpOrigin: IDP }, remotes: { ...c.remotes, retries: 0 } }
})()
const operatorConfig = { ...tenantConfig, auth: { ...tenantConfig.auth, operatorRealm: REALM, operatorClientId: OP_CLIENT } }

let kc: FakeKeycloak
let net: FakeNetwork
let assigned: string[]
let posted: { url: string; fields: Record<string, string> }[]
let injected: string[]
let bootError: unknown

/** mfe-operator's stand-in: reads the user, the workspace, the operator flag and permission from the SDK. */
async function operatorModule(): Promise<{ default: ComponentType }> {
  const { useCurrentUser, useHasPermission, useIsOperator, useSessionContext, useSignOut, useWorkspace } = await import(
    '@bcbp-solutions-fzc-llc/frontend-sdk/react'
  )
  function Operator() {
    const user = useCurrentUser()
    const workspace = useWorkspace()
    const signOut = useSignOut()
    return createElement(
      'main',
      null,
      createElement('h1', null, `Operator console for ${user?.name ?? 'nobody'} in ${workspace?.realm ?? '?'}`),
      createElement('p', null, `operator ${String(useIsOperator())}, manage platform ${String(useHasPermission('manage', 'platform'))}, context ${String(useSessionContext())}`),
      createElement('p', null, `at ${window.location.pathname}`),
      createElement('button', { type: 'button', onClick: () => void signOut() }, 'Sign out'),
    )
  }
  return { default: Operator }
}

async function unload(): Promise<void> {
  await act(async () => {
    for (const r of roots.splice(0)) r.unmount()
  })
  document.body.replaceChildren()
}

async function load(path?: string): Promise<void> {
  await unload()
  delete (globalThis as Record<symbol, unknown>)[RUNTIME_KEY]
  delete (globalThis as Record<string, unknown>)[CONTAINER]
  vi.resetModules()
  if (path) window.history.replaceState(null, '', path)
  const app = document.createElement('div')
  app.id = 'app'
  document.body.appendChild(app)
  const { bootstrap } = await import('../../src/app/bootstrap/bootstrap')
  await act(async () => void bootstrap().catch((e: unknown) => (bootError = e)))
}

async function until(done: () => boolean, what: string): Promise<void> {
  await waitFor(
    () => {
      if (bootError) throw bootError
      if (!done()) throw new Error(`not yet: ${what}; the page shows: ${document.body.textContent}`)
    },
    { timeout: 5_000 },
  )
}

const signInButton = () => screen.findByRole('button', { name: 'Sign in as platform operator' }, { timeout: 5_000 })
const storedValues = () =>
  [localStorage, sessionStorage].flatMap((s) => Object.keys(s).map((k) => `${k}=${s.getItem(k)}`)).join('\n')

/**
 * A first visit: the SDK tries one silent restore (prompt=none, no UI) at the operator realm, which has no
 * session, so Keycloak answers login_required and the page lands on the sign-in dialog.
 */
async function firstVisit(path = '/'): Promise<void> {
  await load(path)
  await until(() => assigned.length > 0, 'the silent restore redirect')
  const silent = new URL(assigned[0]!)
  expect(silent.pathname).toBe(`/realms/${REALM}/protocol/openid-connect/auth`)
  expect(silent.searchParams.get('prompt')).toBe('none')
  assigned.length = 0
  const answer = new URL(kc.deny(silent.href, 'login_required'))
  await load(answer.pathname + answer.search)
  await signInButton()
  expect(assigned).toEqual([]) // the interactive sign-in waits for the click
}

/** Clicks the operator sign-in, then follows Keycloak's approval back to the callback. */
async function signInAsOperator(path = '/'): Promise<void> {
  await firstVisit(path)
  await userEvent.click(await signInButton())
  await until(() => assigned.length > 0, 'the redirect to Keycloak')
  const authorize = assigned.at(-1)!
  assigned.length = 0
  const cb = new URL(kc.approve(authorize))
  await load(cb.pathname + cb.search)
  await screen.findByRole('heading', { name: /Operator console for/ }, { timeout: 5_000 })
}

beforeEach(() => {
  kc = new FakeKeycloak()
  kc.clientByRealm.set(REALM, OP_CLIENT)
  net = new FakeNetwork(kc, ORIGIN)
  assigned = []
  posted = []
  injected = []
  bootError = undefined
  net
    .on('GET /config/runtime.json', operatorConfig)
    .on('GET /version.json', { version: 'test' })
    .on('GET /remotes/manifest.json', { operator: { entry: ENTRY, version: '1.0.0', ownerDomain: 'iam' } })
  vi.stubGlobal('fetch', net.fetch)
  vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel)
  const record = (u: string | URL) => void assigned.push(String(u))
  vi.spyOn(window.location, 'assign').mockImplementation(record)
  vi.spyOn(window.location, 'replace').mockImplementation(record)
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    const fields = Object.fromEntries([...new FormData(this)].map(([k, v]) => [k, String(v)]))
    posted.push({ url: `${this.method.toUpperCase()} ${this.action}`, fields })
  })
  const append = document.head.appendChild.bind(document.head)
  vi.spyOn(document.head, 'appendChild').mockImplementation(<T extends Node>(node: T): T => {
    if (!(node instanceof HTMLScriptElement)) return append(node)
    const src = new URL(node.src, ORIGIN)
    injected.push(src.pathname)
    ;(globalThis as Record<string, unknown>)[CONTAINER] = {
      init: () => {},
      get: async (m: string) => {
        if (m !== './App') throw new Error(`Module "${m}" does not exist in container.`)
        const r = await operatorModule()
        return () => r
      },
    }
    setTimeout(() => node.onload?.(new Event('load')))
    return node
  })
})

afterEach(async () => {
  await unload()
  delete (globalThis as Record<symbol, unknown>)[RUNTIME_KEY]
  delete (globalThis as Record<string, unknown>)[CONTAINER]
  FakeBroadcastChannel.reset()
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

describe('the operator deployment, end to end', () => {
  it('sign-in by click → the operator realm (PKCE, operator client) → /operator, with no PUB-1, no P-35 and no /t/ URL', async () => {
    await firstVisit('/')
    await userEvent.click(await signInButton())
    await until(() => assigned.length > 0, 'the redirect to Keycloak')

    const authorize = new URL(assigned[0]!)
    expect(`${authorize.origin}${authorize.pathname}`).toBe(`${IDP}/realms/${REALM}/protocol/openid-connect/auth`)
    expect(authorize.searchParams.get('client_id')).toBe(OP_CLIENT)
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authorize.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/auth/callback`)

    assigned.length = 0
    const cb = new URL(kc.approve(authorize.href))
    await load(cb.pathname + cb.search)
    await screen.findByRole('heading', { name: `Operator console for Ada Lovelace in ${REALM}` }, { timeout: 5_000 })

    expect(window.location.pathname).toBe('/operator')
    expect(screen.getByText('operator true, manage platform true, context undefined')).toBeInTheDocument()
    expect(kc.requests.map((r) => r.grant)).toEqual(['authorization_code'])
    expect(net.sent('/api/v1/public/tenants/resolve')).toEqual([])
    expect(net.sent('/api/v1/me/session-context')).toEqual([])
    expect(injected).toEqual([ENTRY])
    expect(storedValues()).not.toMatch(/at-[0-9a-f]|eyJ|refresh/)
    expect(storedValues()).not.toMatch(/\/t\//) // no workspace cache entry
  })

  it('a deep link under /operator comes back to it after sign-in', async () => {
    await signInAsOperator('/operator/tenants')
    expect(window.location.pathname).toBe('/operator/tenants')
    expect(screen.getByText('at /operator/tenants')).toBeInTheDocument()
  })

  it('draws the shell frame around the remote: the console links, the current one following the URL, and data-shell-frame', async () => {
    await signInAsOperator('/operator/tenants')
    const nav = screen.getByRole('navigation', { name: 'Sections' })
    // One main menu, "Operator", open while the user is in the console, with the four sections under it.
    const menu = within(nav).getByRole('button', { name: 'Operator' })
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Tenants', 'Ownerless', 'Departments', 'Plans'])
    expect(within(nav).getByRole('link', { name: 'Tenants' })).toHaveAttribute('aria-current', 'page')
    expect(document.documentElement.getAttribute('data-shell-frame')).toBe('operator')
    await userEvent.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(menu)
    await userEvent.click(within(nav).getByRole('link', { name: 'Departments' }))
    expect(window.location.pathname).toBe('/operator/departments')
    expect(await screen.findByText('at /operator/departments')).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: 'Departments' })).toHaveAttribute('aria-current', 'page')
    await unload()
    expect(document.documentElement.hasAttribute('data-shell-frame')).toBe(false)
  })

  it('clicking the link of the page the user is on keeps the remote (its state is not lost)', async () => {
    await signInAsOperator('/operator/tenants')
    const mounted = screen.getByText('at /operator/tenants')
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('link', { name: 'Tenants' }))
    expect(screen.getByText('at /operator/tenants')).toBe(mounted)
  })

  it("a remote's navigate() to another /operator page opens it there, with no page load", async () => {
    await signInAsOperator('/operator/tenants')
    const { navigate } = await import('@bcbp-solutions-fzc-llc/frontend-sdk/nav')
    act(() => navigate('operator', '/operator/plans'))
    expect(await screen.findByText('at /operator/plans')).toBeInTheDocument()
    expect(assigned).toEqual([])
  })

  it('sign-out is global to the operator realm with the operator client, then waits for a click', async () => {
    await signInAsOperator()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await until(() => posted.length > 0, 'the sign-out POST')
    expect(posted[0]!.url).toBe(`POST ${IDP}/realms/${REALM}/protocol/openid-connect/logout`)
    expect(posted[0]!.fields.client_id).toBe(OP_CLIENT)
    await screen.findByRole('dialog', { name: 'You are signed out' })
    // The next load asks for a click and credentials: nothing signs in on its own.
    assigned.length = 0
    await load('/operator')
    await screen.findByRole('dialog', { name: 'You are signed out' })
    expect(assigned).toEqual([])
  })

  it('a reload with a live SSO session restores silently, to the operator realm only', async () => {
    await signInAsOperator()
    assigned.length = 0
    await load('/operator')
    await until(() => assigned.length > 0, 'the silent restore')
    const restore = new URL(assigned[0]!)
    expect(restore.pathname).toBe(`/realms/${REALM}/protocol/openid-connect/auth`)
    expect(restore.searchParams.get('prompt')).toBe('none')
    expect(net.sent('/api/v1/public/tenants/resolve')).toEqual([])
  })
})

describe('the tenant deployment next to it', () => {
  it('has no operator route: /operator shows the email screen and never the operator realm or remote', async () => {
    net.on('GET /config/runtime.json', tenantConfig).on('GET /remotes/manifest.json', {})
    await load('/operator')
    await screen.findByRole('textbox', { name: /work email or workspace name/i }, { timeout: 5_000 })
    expect(screen.queryByRole('button', { name: 'Sign in as platform operator' })).toBeNull()
    expect(assigned).toEqual([])
    expect(injected).toEqual([])
  })
})
