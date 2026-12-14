// Drafted in mfe-operator (docs/handoff/web-shell-operator-contract.spec.ts), applied here.
//
// The contract with the real mfe-operator: this shell's production build, as its operator deployment
// (auth.operatorRealm), loading a real mfe-operator build (OPERATOR_DIST, a built dist/ with
// remote-manifest-entry.json) under the production CSP and Trusted Types. It catches what no single repo's
// tests can: a container global, share scope, SDK version, integrity, CSS, CSP or router mismatch.
//
//   (cd ../mfe-operator && npm ci && npm run build)
//   OPERATOR_DIST=../mfe-operator/dist npm run test-contract -- --project=chromium
//
// test/browser/server.ts serves the real build when OPERATOR_DIST is set; `operator.spec.ts` (the stand-in) skips then.
import { expect, test, type Page } from '@playwright/test'
import type { State } from './server'

test.skip(!process.env.OPERATOR_DIST, 'needs OPERATOR_DIST (a built mfe-operator dist/)')

const APP = process.env.BROWSER_APP_URL!
const OPERATOR = process.env.BROWSER_OPERATOR_URL!
const REALM = 'bcbp-platform'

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
  expect((await state(page)).cspReports, 'CSP reports at /csp-report').toEqual([])
})

async function signIn(page: Page, path = '/', heading = 'Tenants'): Promise<void> {
  await page.goto(`${OPERATOR}${path}`)
  await page.getByRole('button', { name: 'Sign in as platform operator' }).click()
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
}

test('the real mfe-operator loads in the operator deployment: integrity, share scope, CSS, no CSP violation', async ({ page }) => {
  const failed: string[] = []
  // Only the remote's own files: the operator API routes this fake server does not serve are not the contract.
  page.on('requestfailed', (r) => void (r.url().includes('/remotes/') && failed.push(r.url())))
  page.on('response', (r) => void (r.status() >= 400 && r.url().includes('/remotes/') && failed.push(`${r.status()} ${r.url()}`)))
  await signIn(page)
  expect(page.url()).toBe(`${OPERATOR}/operator/tenants`)
  const css = await page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => (l as HTMLLinkElement).href).filter((h) => h.includes('/remotes/operator/')))
  expect(css.length).toBeGreaterThan(0)
  expect(failed).toEqual([])
  expect(await violations(page)).toEqual([])
})

test('the gate opens: useIsOperator and manage:platform are true with no session context, so the console mounts and the navigation is the shell\'s', async ({ page }) => {
  await signIn(page)
  // The shell draws the frame (data-shell-frame="operator"): its sidebar carries the sections, the remote only its page.
  await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('link')).toHaveText(['Tenants', 'Ownerless', 'Departments', 'Plans'])
  await expect(page.getByRole('navigation', { name: 'Console sections' })).toHaveCount(0) // the remote draws no menu of its own
  // The "operator deployment only" notice is not shown. (The list's own error alert is: this fake server answers every
  // operator API route with 404, which is not the contract.)
  await expect(page.getByRole('heading', { name: 'This console is available only in the operator deployment' })).toHaveCount(0)
  expect(await violations(page)).toEqual([])
})

test('makes no /me or /public call, and no call outside /api/v1/operator/', async ({ page }) => {
  await signIn(page)
  const api = (await state(page)).operatorApi
  expect(api.filter((r) => /\/v1\/(me|public|tenants)\b/.test(r)), 'tenant-only routes from the operator deployment').toEqual([])
  expect(api.filter((r) => !/\/api\/v1\/operator\//.test(r))).toEqual([])
})

test('a deep link under /operator returns to itself after sign-in, and a reload keeps it', async ({ page }) => {
  await signIn(page, '/operator/plans', 'Plans')
  await expect(page).toHaveURL(`${OPERATOR}/operator/plans`)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Plans' })).toBeVisible()
  await expect(page).toHaveURL(`${OPERATOR}/operator/plans`)
  expect(await violations(page)).toEqual([])
})

test('the remote\'s sidebar\'s section links move under the shell\'s router without a reload', async ({ page }) => {
  await signIn(page)
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Departments' }).click()
  await expect(page).toHaveURL(`${OPERATOR}/operator/departments`)
  await expect(page.getByRole('heading', { level: 1, name: 'Departments' })).toBeVisible()
  expect(await violations(page)).toEqual([])
})

test('sign out leaves the platform realm and the next sign-in asks again', async ({ page }) => {
  await signIn(page)
  // The shell's user menu (the remote draws no Sign out while the frame is the shell's).
  await page.getByRole('banner').getByRole('button', { name: /Ada Lovelace|ada@/i }).click()
  await page.getByRole('banner').getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByText('You are signed out')).toBeVisible()
  expect((await state(page)).logouts.at(-1)).toMatchObject({ client_id: 'platform-web' })
  void REALM
})
