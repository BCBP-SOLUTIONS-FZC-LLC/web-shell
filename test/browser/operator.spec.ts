// The operator deployment (auth.operatorRealm) in real engines under the production CSP and Trusted Types:
// the same production build at its own origin, signing a platform operator in to the platform realm with its
// own client, and loading the `operator` remote through the integrity check. The remote here is a stand-in
// built on the shell's shared React and SDK (server.ts); the real mfe-operator has no build yet.
//
// Locks what happy-dom cannot: no CSP violation on the operator path (the silent restore, the redirect to the
// platform realm, the token call, the sign-out form POST under form-action), Trusted Types for the remote's
// entry, no PUB-1 or P-35 call, and no token in storage.
import { expect, test, type Page } from '@playwright/test'
import type { State } from './server'

const APP = process.env.BROWSER_APP_URL!
const OPERATOR = process.env.BROWSER_OPERATOR_URL!
const IDP = process.env.BROWSER_IDP_URL!
const REALM = 'bcbp-platform'
const CLIENT = 'platform-web'

test.skip(!!process.env.REMOTE_DIST || !!process.env.ME_DIST || !!process.env.OPERATOR_DIST || !!process.env.BILLING_OPERATOR_DIST, 'a contract run (REMOTE_DIST, ME_DIST, OPERATOR_DIST or BILLING_OPERATOR_DIST)')

// The recorders (state, reset) live on the tenant app's server; the operator origin only serves the page.
const state = async (page: Page): Promise<State> => (await page.request.get(`${APP}/__test/state`)).json()
const violations = (page: Page) => page.evaluate(() => (window as unknown as { __violations: string[] }).__violations)

test.beforeEach(async ({ page }) => {
  await page.request.get(`${APP}/__test/reset`)
  await page.addInitScript(() => {
    const w = window as unknown as { __violations: string[] }
    w.__violations = []
    document.addEventListener('securitypolicyviolation', (e) => w.__violations.push(`${e.violatedDirective} ${e.blockedURI}`))
  })
})

test.afterEach(async ({ page }) => {
  const s = await state(page)
  expect(s.cspReports, 'CSP reports at /csp-report').toEqual([])
  expect(s.operatorApi, 'IAM calls from the operator deployment (no PUB-1, no P-35)').toEqual([])
})

/** The first visit: a silent restore at the platform realm (login_required), then the sign-in dialog, then the click. */
async function signIn(page: Page, path = '/'): Promise<void> {
  await page.goto(`${OPERATOR}${path}`)
  await expect(page.getByRole('dialog', { name: 'Platform operator console' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign in as platform operator' }).click()
  await expect(page.getByRole('heading', { name: `Operator console for Ada Lovelace in ${REALM}` })).toBeVisible()
}

test('first visit → silent restore → sign-in by click → the platform realm (PKCE, operator client) → /operator', async ({ page }) => {
  const authorize: URL[] = []
  page.on('request', (r) => void (r.url().startsWith(`${IDP}/realms/`) && r.url().includes('/protocol/openid-connect/auth') && authorize.push(new URL(r.url()))))
  await signIn(page)

  // The silent attempt (no UI) came first, then the click's interactive one; both name the operator realm and client.
  expect(authorize.map((u) => u.searchParams.get('prompt'))).toEqual(['none', null])
  for (const u of authorize) {
    expect(u.pathname).toBe(`/realms/${REALM}/protocol/openid-connect/auth`)
    expect(u.searchParams.get('client_id')).toBe(CLIENT)
    expect(u.searchParams.get('code_challenge_method')).toBe('S256')
    expect(u.searchParams.get('redirect_uri')).toBe(`${OPERATOR}/auth/callback`)
  }
  expect(page.url()).toBe(`${OPERATOR}/operator`)
  await expect(page.getByText('operator true, manage platform true, context undefined')).toBeVisible()
  expect((await state(page)).tokenRequests).toBe(1)
  const stored = await page.evaluate(() =>
    [localStorage, sessionStorage].flatMap((s) => Object.keys(s).map((k) => `${k}=${s.getItem(k)}`)).join('\n'),
  )
  expect(stored).not.toMatch(/at-|eyJ|refresh/)
  expect(stored).not.toMatch(/\/t\/|tenant-/) // no workspace cache entry
  expect(await violations(page)).toEqual([])
})

test('a deep link under /operator returns to it after sign-in, and a reload restores silently', async ({ page }) => {
  await signIn(page, '/operator/tenants')
  expect(page.url()).toBe(`${OPERATOR}/operator/tenants`)
  await page.reload()
  await expect(page.getByRole('heading', { name: `Operator console for Ada Lovelace in ${REALM}` })).toBeVisible()
  expect(page.url()).toBe(`${OPERATOR}/operator/tenants`)
  expect((await state(page)).discoveries).toEqual([]) // no realm probe: nothing is cached to confirm
  expect(await violations(page)).toEqual([])
})

test('the shell frame: sidebar and top bar around the remote, the current link follows the URL, the sizes published, data-shell-frame set', async ({ page }) => {
  await signIn(page, '/operator/tenants')
  const nav = page.getByRole('navigation', { name: 'Sections' })
  await expect(page.getByRole('complementary', { name: 'Workspace and sections' })).toBeVisible()
  await expect(page.getByText('Operator console', { exact: true }).first()).toBeAttached()
  await expect(nav.getByRole('button', { name: 'Operator' })).toHaveAttribute('aria-expanded', 'true')
  for (const name of ['Tenants', 'Ownerless', 'Departments', 'Plans']) await expect(nav.getByRole('link', { name })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Toggle sidebar' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Tenants' })).toHaveAttribute('aria-current', 'page')

  await nav.getByRole('link', { name: 'Plans' }).click()
  await expect(page).toHaveURL(`${OPERATOR}/operator/plans`)
  await expect(nav.getByRole('link', { name: 'Plans' })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Tenants' })).not.toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { name: `Operator console for Ada Lovelace in ${REALM}` })).toBeVisible()

  const root = await page.evaluate(() => ({
    frame: document.documentElement.getAttribute('data-shell-frame'),
    width: document.documentElement.style.getPropertyValue('--shell-sidebar-width'),
    header: document.documentElement.style.getPropertyValue('--shell-header-height'),
  }))
  expect(root.frame).toBe('operator')
  // Wide screen: the sidebar is beside the page, and the published width is its real width.
  const sidebarWidth = await page.getByRole('complementary', { name: 'Workspace and sections' }).evaluate((el) => (el as HTMLElement).offsetWidth)
  expect(sidebarWidth).toBeGreaterThan(0)
  expect(root.width).toBe(`${sidebarWidth}px`)
  expect(root.header).toBe('0px') // the narrow-screen bar is hidden
  expect(await violations(page)).toEqual([])
})

test('sign-out POSTs to the platform realm under form-action with the operator client, then waits for a click', async ({ page }) => {
  await signIn(page)
  await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible()
  await expect.poll(async () => (await state(page)).logouts.length).toBe(1)
  const { logouts } = await state(page)
  expect(logouts[0]).toMatchObject({ client_id: CLIENT, realm: REALM, post_logout_redirect_uri: `${OPERATOR}/` })
  expect(logouts[0]!.id_token_hint).toBeTruthy()
  await expect(page).toHaveURL(`${OPERATOR}/`)
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible()
  expect(await violations(page)).toEqual([])

  // Credentials are asked for again (prompt=login), not a silent pass on a live SSO session.
  const authorize = page.waitForRequest((r) => r.url().startsWith(`${IDP}/realms/${REALM}/protocol/openid-connect/auth`))
  await page.getByRole('button', { name: 'Sign in' }).click()
  expect(new URL((await authorize).url()).searchParams.get('prompt')).toBe('login')
})

test('the tenant deployment has no operator route: /operator there shows the email screen, never the operator realm', async ({ page }) => {
  await page.goto(`${APP}/operator`)
  await expect(page.getByRole('textbox', { name: /work email or workspace name/i })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in as platform operator' })).toHaveCount(0)
  expect(await violations(page)).toEqual([])
})
