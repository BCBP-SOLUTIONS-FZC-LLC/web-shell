// The contract with the real mfe-billing (Commercial spec WS-COM-13): this shell's production build loading the two
// builds of one repo under the production CSP and Trusted Types. `billing` at /t/<slug>/billing (BILLING_DIST, the
// repo's dist/tenant) and `billing-operator` at /operator/billing (BILLING_OPERATOR_DIST, its dist/operator). It
// catches what no single repo's tests can: a container global, share scope (the SDK version the remote requires
// against the one the shell shares), integrity, CSS, CSP or router mismatch between the builds. A deep link must
// survive the sign-in and a reload.
//
//   (cd ../mfe-billing && npm ci && npm run build)
//   BILLING_DIST=../mfe-billing/dist/tenant BILLING_OPERATOR_DIST=../mfe-billing/dist/operator \
//     npm run test-contract -- --project=chromium
//
// The fake server (test/browser/server.ts) answers none of Commercial's API but UM-T1 (the shell's own quota banner asks it):
// a 404 for each other call, which the pages show as "This item no longer exists". Only the remotes' own files, the router
// and the CSP are the contract here.
import { expect, test, type Page } from '@playwright/test'
import type { State } from './server'

const APP = process.env.BROWSER_APP_URL!
const OPERATOR = process.env.BROWSER_OPERATOR_URL!
const EMAIL = 'ada@acme.test'

const state = async (page: Page): Promise<State> => (await page.request.get(`${APP}/__test/state`)).json()
const violations = (page: Page) => page.evaluate(() => (window as unknown as { __violations: string[] }).__violations)
const remoteCss = (page: Page, remote: string) =>
  page.evaluate((r) => [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => (l as HTMLLinkElement).href).filter((h) => h.includes(`/remotes/${r}/`)), remote)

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

test.describe('billing (tenant deployment)', () => {
  test.skip(!process.env.BILLING_DIST, 'needs BILLING_DIST (mfe-billing dist/tenant)')

  async function signIn(page: Page): Promise<void> {
    await page.goto(`${APP}/`)
    await page.getByRole('textbox', { name: /work email or workspace name/i }).fill(EMAIL)
    await page.getByRole('button', { name: /^continue$/i }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  }
  const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Sections' })
  /** The Plan & Billing group opens on a click (it starts closed, outside Billing); its links are then there. */
  const openBilling = async (page: Page) => {
    const group = sidebar(page).getByRole('button', { name: 'Plan & Billing' })
    if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click()
  }

  test('the real billing loads in the shell at /t/<slug>/billing: integrity, share scope, CSS, no CSP violation', async ({ page }) => {
    const failed: string[] = []
    // Only the remote's own files: the Commercial routes this fake server does not serve are not the contract.
    page.on('requestfailed', (r) => void (r.url().includes('/remotes/') && failed.push(r.url())))
    page.on('response', (r) => void (r.status() >= 400 && r.url().includes('/remotes/') && failed.push(`${r.status()} ${r.url()}`)))
    await signIn(page)
    await openBilling(page)
    await sidebar(page).getByRole('link', { name: 'Seats' }).click()
    await expect(page).toHaveURL(`${APP}/t/acme/billing/seats`)
    await expect(page.getByRole('heading', { name: 'Seats', exact: true })).toBeVisible()
    expect((await remoteCss(page, 'billing')).length).toBeGreaterThan(0)
    // The remote evaluated: its own error screen is not what the page shows.
    await expect(page.getByText('Something went wrong.')).toHaveCount(0)
    expect(failed).toEqual([])
    expect(await violations(page)).toEqual([])
  })

  test("the shell's Plan & Billing sub-menu moves between the remote's pages under the shell's router, and marks the open one", async ({ page }) => {
    await signIn(page)
    await openBilling(page)
    for (const [name, path] of [['Usage', 'usage'], ['Invoices', 'invoices'], ['History', 'history'], ['Add-ons', 'add-ons']] as const) {
      await sidebar(page).getByRole('link', { name }).click()
      await expect(page).toHaveURL(`${APP}/t/acme/billing/${path}`)
      await expect(sidebar(page).getByRole('link', { name })).toHaveAttribute('aria-current', 'page')
    }
    expect(await violations(page)).toEqual([])
  })

  test('a deep link, with its query, survives the sign-in and a reload', async ({ page }) => {
    await signIn(page)
    const deep = `${APP}/t/acme/billing/seats?buy=2`
    await page.goto(deep)
    await expect(page.getByRole('heading', { name: 'Seats', exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Seats', exact: true })).toBeVisible()
    expect(page.url()).toBe(deep)
    expect(await violations(page)).toEqual([])
  })

  test("Billing's slug-free return URL (/billing?checkout=…) ends under /t/<slug>/billing, in the remote (WS-COM-4)", async ({ page }) => {
    await signIn(page)
    await page.goto(`${APP}/billing?checkout=success`)
    // The remote reads the return parameter and clears it from the address: the path is what must be under the workspace.
    await expect(page).toHaveURL(/\/t\/acme\/billing(\?.*)?$/)
    expect((await remoteCss(page, 'billing')).length).toBeGreaterThan(0)
    await expect(page.getByText('Something went wrong.')).toHaveCount(0)
    expect(await violations(page)).toEqual([])
  })
})

test.describe('billing-operator (operator deployment)', () => {
  test.skip(!process.env.BILLING_OPERATOR_DIST, 'needs BILLING_OPERATOR_DIST (mfe-billing dist/operator)')

  const signIn = async (page: Page, path: string) => {
    await page.goto(`${OPERATOR}${path}`)
    await page.getByRole('button', { name: 'Sign in as platform operator' }).click()
  }

  test('the real billing-operator loads at /operator/billing: integrity, share scope, CSS, no CSP violation', async ({ page }) => {
    const failed: string[] = []
    page.on('requestfailed', (r) => void (r.url().includes('/remotes/') && failed.push(r.url())))
    page.on('response', (r) => void (r.status() >= 400 && r.url().includes('/remotes/') && failed.push(`${r.status()} ${r.url()}`)))
    await signIn(page, '/operator/billing/shortfalls')
    await expect(page.getByRole('heading', { name: 'Shortfall queue' })).toBeVisible()
    expect(page.url()).toBe(`${OPERATOR}/operator/billing/shortfalls`)
    expect((await remoteCss(page, 'billing-operator')).length).toBeGreaterThan(0)
    await expect(page.getByText('Something went wrong.')).toHaveCount(0)
    expect(failed).toEqual([])
    expect(await violations(page)).toEqual([])
  })

  test("the operator sidebar's Billing section opens the Commercial pages, and a reload stays put", async ({ page }) => {
    await signIn(page, '/operator/billing/shortfalls')
    await expect(page.getByRole('heading', { name: 'Shortfall queue' })).toBeVisible()
    const nav = page.getByRole('navigation', { name: 'Sections' })
    await nav.getByRole('link', { name: 'Price book' }).click()
    await expect(page).toHaveURL(`${OPERATOR}/operator/billing/price-book`)
    await expect(nav.getByRole('link', { name: 'Price book' })).toHaveAttribute('aria-current', 'page')
    await page.reload()
    await expect(page).toHaveURL(`${OPERATOR}/operator/billing/price-book`)
    await expect(page.getByText('Something went wrong.')).toHaveCount(0)
    expect(await violations(page)).toEqual([])
  })

  test('the tenant deployment does not list it, and the operator deployment keeps its own remote beside it', async ({ page }) => {
    const tenantManifest = await (await page.request.get(`${APP}/remotes/manifest.json`)).json()
    expect(Object.keys(tenantManifest)).not.toContain('billing-operator')
    const operatorManifest = await (await page.request.get(`${OPERATOR}/remotes/manifest.json`)).json()
    expect(Object.keys(operatorManifest)).toEqual(expect.arrayContaining(['operator', 'billing-operator']))
  })
})
