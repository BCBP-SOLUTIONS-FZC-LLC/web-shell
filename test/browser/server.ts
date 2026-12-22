// The real-browser suite's servers (test/browser/README.md), modelled on platform-reactcommon
// test/browser/server.ts:
//
// - the app (https://127.0.0.1:<port>): the production build in dist/ with the PRODUCTION response
//   headers (platform-reactcommon examples/cloudfront/csp.mjs, copied below), the nginx SPA rule, a
//   runtime config pointed at the fake Keycloak, a manifest with one remote whose entry is a stub
//   built only on the shared SDK (as mfe-dashboard is), IAM PUB-1, P-35, P-1 and P-27, and recorders for
//   /otel/* and /csp-report;
// - a fake Keycloak on a second origin (https://127.0.0.1:<port>): authorize (the user is taken as
//   signed in), the token endpoint with PKCE and CORS, and the end-session endpoint the SDK's
//   global sign-out POSTs a form to.
//
// With REMOTE_DIST set to a built mfe-dashboard's dist/ (the dashboard contract run, CI `Dashboard
// contract`), the manifest's `dashboard` is that real build instead of the stub: its remoteEntry.js and
// chunks served under /remotes/dashboard/<version>/, with the integrity its build wrote to
// remote-manifest-entry.json.
//
// HTTPS with a throwaway self-signed certificate: the production CSP has upgrade-insecure-requests,
// which WebKit applies to http://127.0.0.1 too. Tests read what the servers saw at GET /__test/state.
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServer, type Server } from 'node:https'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'
import { PlatformProblemTypes } from '@bcbp-solutions-fzc-llc/frontend-sdk/problem'
import { mockProblem } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'

const ROOT = join(import.meta.dirname, '..', '..')
const DIST = join(ROOT, 'dist')
const BUILD_DIR = join(import.meta.dirname, '.build')
export const CLIENT = 'tender-web'
export const EMAIL = 'ada@acme.test'
/** The remote this shell loads (src/app/routes/App.tsx DASHBOARD_REMOTE): manifest key, container `__platform_mfe_<name>`, path. */
export const REMOTE = 'dashboard'
const REALM = 'tenant-acme'
/** The operator deployment (auth.operatorRealm): its realm, its own client, the remote it shows. */
export const OPERATOR_REALM = 'bcbp-platform'
export const OPERATOR_CLIENT = 'platform-web'
export const OPERATOR_REMOTE = 'operator'
/** The OIDC client of each realm the fake Keycloak serves. */
const CLIENTS: Record<string, string> = { [REALM]: CLIENT, [OPERATOR_REALM]: OPERATOR_CLIENT }
/** The Keycloak origin nginx/security.d/csp.conf.example names; replaced with this run's. */
const EXAMPLE_IDP = 'https://auth.bcbpsolutions.com'

/**
 * The platform CSP, read from nginx/security.d/csp.conf.example: the one copy in this repository of
 * platform-reactcommon examples/cloudfront/csp.mjs (which is not published in a package), with this
 * run's Keycloak origin in place of the example's.
 */
export function buildCsp(idpOrigin: string): string {
  const conf = readFileSync(join(ROOT, 'nginx/security.d/csp.conf.example'), 'utf8')
  const csp = /add_header\s+Content-Security-Policy\s+"([^"]+)"/.exec(conf)?.[1]
  if (!csp?.includes(EXAMPLE_IDP)) throw new Error(`test/browser: no CSP naming ${EXAMPLE_IDP} in nginx/security.d/csp.conf.example`)
  return csp.replaceAll(EXAMPLE_IDP, idpOrigin)
}

/** A self-signed certificate for 127.0.0.1 in .build/ (made once with openssl; valid 30 days). */
function certificate(): { key: Buffer; cert: Buffer } {
  const key = join(BUILD_DIR, 'tls-key.pem')
  const cert = join(BUILD_DIR, 'tls-cert.pem')
  if (!existsSync(key) || !existsSync(cert)) {
    mkdirSync(BUILD_DIR, { recursive: true })
    // prettier-ignore
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '30',
      '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' })
  }
  return { key: readFileSync(key), cert: readFileSync(cert) }
}

/**
 * The remote's entry: defines __platform_mfe_dashboard as remoteEntry.js does, and builds the dashboard
 * from the shell's shared React and SDK (no bundle of its own), reading the user, navigation and
 * sign-out through SDK hooks.
 */
const REMOTE_ENTRY = `(() => {
  let scope
  const shared = async (name) => {
    const versions = scope[name]
    return (await versions[Object.keys(versions)[0]].get())()
  }
  window.__platform_mfe_dashboard = {
    init(s) { scope = s },
    async get(module) {
      if (module !== './App') throw new Error('Module "' + module + '" does not exist in container.')
      const React = await shared('react')
      const sdk = await shared('@bcbp-solutions-fzc-llc/frontend-sdk/react')
      const nav = await shared('@bcbp-solutions-fzc-llc/frontend-sdk/nav')
      const h = React.createElement
      function Dashboard() {
        const user = sdk.useCurrentUser()
        const workspace = sdk.useWorkspace()
        const canManage = sdk.useHasPermission('manage', 'members')
        const signOut = sdk.useSignOut()
        // As a remote's own router does: the URL is read once, when it mounts.
        const mountedAt = React.useState(() => window.location.pathname)[0]
        return h('main', null,
          h('h1', null, 'Dashboard for ' + (user && user.name) + ' in ' + (workspace && workspace.slug)),
          h('p', null, 'Mounted at ' + mountedAt),
          canManage ? h('button', { type: 'button' }, 'Invite') : null,
          h('button', { type: 'button', onClick: () => nav.navigate('dashboard', '/t/' + workspace.slug + '/dashboard/members') }, 'Members'),
          h('button', { type: 'button', onClick: () => void signOut() }, 'Sign out'))
      }
      return () => ({ default: Dashboard })
    },
  }
})()
`

/** mfe-operator's stand-in: container __platform_mfe_operator, built on the shell's shared React and SDK. */
const OPERATOR_ENTRY = `(() => {
  let scope
  const shared = async (name) => {
    const versions = scope[name]
    return (await versions[Object.keys(versions)[0]].get())()
  }
  window.__platform_mfe_operator = {
    init(s) { scope = s },
    async get(module) {
      if (module !== './App') throw new Error('Module "' + module + '" does not exist in container.')
      const React = await shared('react')
      const sdk = await shared('@bcbp-solutions-fzc-llc/frontend-sdk/react')
      const h = React.createElement
      function Operator() {
        const user = sdk.useCurrentUser()
        const workspace = sdk.useWorkspace()
        const signOut = sdk.useSignOut()
        return h('main', null,
          h('h1', null, 'Operator console for ' + (user && user.name) + ' in ' + (workspace && workspace.realm)),
          h('p', null, 'operator ' + sdk.useIsOperator() + ', manage platform ' + sdk.useHasPermission('manage', 'platform') + ', context ' + sdk.useSessionContext()),
          h('button', { type: 'button', onClick: () => void signOut() }, 'Sign out'))
      }
      return () => ({ default: Operator })
    },
  }
})()
`

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')
const jwt = (claims: Record<string, unknown>) =>
  `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify(claims))}.${b64url('sig')}`

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}

export interface State {
  otel: { path: string; body: string }[]
  cspReports: string[]
  logouts: Record<string, string>[]
  tokenRequests: number
  /** Realms whose OIDC discovery document the page loaded (the SDK's realm probe before a restore, alpha.9). */
  discoveries: string[]
  /** Every /api/ request the operator deployment received: it makes none (no PUB-1, no P-35). */
  operatorApi: string[]
}

async function body(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

type RemoteBuild = { dir: string; base: string; version: string; integrity: string }

/** A built remote's dist/ with its remote-manifest-entry.json, named by the env variable `variable`, whose one entry must be `expected`. */
function builtRemote(variable: string, expected: string): RemoteBuild | undefined {
  const dist = process.env[variable]
  if (!dist) return undefined
  const dir = normalize(dist.startsWith('/') ? dist : join(ROOT, dist))
  const entryFile = join(dir, 'remote-manifest-entry.json')
  if (!existsSync(entryFile)) throw new Error(`test/browser: ${variable}=${dist} has no remote-manifest-entry.json; build the remote first.`)
  const entries = Object.entries(JSON.parse(readFileSync(entryFile, 'utf8')) as Record<string, { version: string; integrity: string }>)
  const [name, entry] = entries[0] ?? []
  // The shell loads a remote by its manifest key; a build named otherwise cannot load.
  if (entries.length !== 1 || name !== expected || !entry) {
    throw new Error(`test/browser: ${variable}'s build names its remote ${JSON.stringify(entries.map(([n]) => n))}; this shell loads "${expected}". Rebuild the matching remote, or rename on both sides together.`)
  }
  return { dir, base: `/remotes/${expected}/${entry.version}/`, version: entry.version, integrity: entry.integrity }
}

/** REMOTE_DIST: a built mfe-dashboard dist/ with its remote-manifest-entry.json. */
const remoteBuild = () => builtRemote('REMOTE_DIST', REMOTE)

/** The account remote (src/app/routes/App.tsx ACCOUNT_REMOTE). ME_DIST: a built mfe-me dist/; without it the manifest has no `me`. */
export const ACCOUNT = 'me'
const accountBuild = () => builtRemote('ME_DIST', ACCOUNT)

/** The Plan & Billing remote (App.tsx BILLING_REMOTE). BILLING_DIST: mfe-billing's dist/tenant; without it the manifest has no `billing`. */
export const BILLING = 'billing'
const billingBuild = () => builtRemote('BILLING_DIST', BILLING)

/** The operator console's Commercial remote. BILLING_OPERATOR_DIST: mfe-billing's dist/operator; without it the operator manifest lists only `operator`. */
export const BILLING_OPERATOR = 'billing-operator'
const billingOperatorBuild = () => builtRemote('BILLING_OPERATOR_DIST', BILLING_OPERATOR)

/** OPERATOR_DIST: a built mfe-operator dist/ (the operator contract run); without it the operator deployment serves the stand-in. */
const operatorBuild = () => builtRemote('OPERATOR_DIST', OPERATOR_REMOTE)

const listen = (s: Server) =>
  new Promise<string>((resolve) => s.listen(0, '127.0.0.1', () => resolve(`https://127.0.0.1:${(s.address() as AddressInfo).port}`)))

export async function startServers(): Promise<{ app: string; operator: string; idp: string; close: () => Promise<void> }> {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('test/browser: no dist/index.html. Run `npm run build` first.')
  const tls = certificate()
  let state: State = { otel: [], cspReports: [], logouts: [], tokenRequests: 0, discoveries: [], operatorApi: [] }
  /** Whether the user has a Keycloak SSO session in each realm (prompt=none succeeds). */
  const sso = new Set<string>()
  const codes = new Map<string, { redirectUri: string; challenge: string; nonce: string; realm: string; clientId: string }>()

  const appServer = createServer(tls)
  const idpServer = createServer(tls)
  const operatorServer = createServer(tls)
  const app = await listen(appServer)
  const operator = await listen(operatorServer)
  const idp = await listen(idpServer)
  const config = JSON.parse(readFileSync(join(ROOT, 'public/config/runtime.json'), 'utf8'))
  const runtimeConfig = {
    ...config,
    telemetry: { ...config.telemetry, sampleRatio: 1 },
    // Web Push is offered (the bell's button) only with a VAPID public key; this one is a well-formed P-256 point, not a real key.
    flags: { ...config.flags, 'push.vapidPublicKey': 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U' },
    auth: { ...config.auth, idpOrigin: idp, clientId: CLIENT },
    remotes: { ...config.remotes, retries: 0 },
  }
  const entryPath = `/remotes/${REMOTE}/1.0.0/remoteEntry.js`
  const integrity = `sha384-${createHash('sha384').update(REMOTE_ENTRY).digest('base64')}`
  /** The real dashboard build (REMOTE_DIST), or undefined for the stub. */
  const real = remoteBuild()
  /** The real mfe-me build (ME_DIST), or undefined: then the manifest lists no `me`. */
  const account = accountBuild()
  /** The real mfe-billing tenant build (BILLING_DIST), or undefined: then the manifest lists no `billing`. */
  const billing = billingBuild()
  const manifest = {
    ...(real
      ? { [REMOTE]: { entry: `${real.base}remoteEntry.js`, version: real.version, ownerDomain: 'portal', integrity: real.integrity } }
      : { [REMOTE]: { entry: entryPath, version: '1.0.0', ownerDomain: 'portal', integrity } }),
    ...(account ? { [ACCOUNT]: { entry: `${account.base}remoteEntry.js`, version: account.version, ownerDomain: 'iam', integrity: account.integrity } } : {}),
    ...(billing ? { [BILLING]: { entry: `${billing.base}remoteEntry.js`, version: billing.version, ownerDomain: 'billing', integrity: billing.integrity } } : {}),
  }
  const headers = {
    'Content-Security-Policy': buildCsp(idp),
    'Reporting-Endpoints': 'csp="/csp-report"',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
  }

  const send = (res: ServerResponse, status: number, data: string | Buffer, type: string, extra: Record<string, string> = {}) => {
    res.writeHead(status, { ...headers, 'Content-Type': type, 'Cache-Control': 'no-cache', ...extra })
    res.end(data)
  }
  const json = (res: ServerResponse, status: number, data: unknown) => send(res, status, JSON.stringify(data), 'application/json')

  appServer.on('request', async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', app)
    const p = url.pathname
    if (p === '/__test/state') return json(res, 200, state)
    if (p === '/__test/reset') {
      state = { otel: [], cspReports: [], logouts: [], tokenRequests: 0, discoveries: [], operatorApi: [] }
      sso.clear()
      return json(res, 200, {})
    }
    if (p.startsWith('/otel/')) {
      state.otel.push({ path: p, body: await body(req) })
      return send(res, 204, '', 'text/plain')
    }
    if (p === '/csp-report') {
      state.cspReports.push(await body(req))
      return send(res, 204, '', 'text/plain')
    }
    if (p === '/config/runtime.json') return json(res, 200, runtimeConfig)
    if (p === '/remotes/manifest.json') return json(res, 200, manifest)
    if (!real && p === entryPath) return send(res, 200, REMOTE_ENTRY, TYPES['.js']!)
    const served = [real, account, billing].find((b) => b && p.startsWith(b.base))
    if (served) {
      const real = served
      const file = normalize(join(real.dir, p.slice(real.base.length)))
      if (!file.startsWith(real.dir) || !existsSync(file) || file.endsWith('.map')) return send(res, 404, 'Not Found', 'text/plain')
      return send(res, 200, readFileSync(file), TYPES[extname(file)] ?? 'application/octet-stream')
    }
    if (p === '/api/v1/public/tenants/resolve') {
      const found = url.searchParams.get('identifier') === EMAIL
      return json(res, 200, found ? { found: true, realm: REALM, strategy: 'dedicated' } : { found: false })
    }
    if (p === '/api/v1/me/session-context') {
      if (!req.headers.authorization?.startsWith('Bearer ')) {
        const r = mockProblem(PlatformProblemTypes.Unauthorized)
        return send(res, r.status, await r.text(), r.headers.get('content-type') ?? 'application/problem+json')
      }
      return json(res, 200, {
        tenant_id: '7d3c1f9e-2b4a-4c6d-8e0f-1a2b3c4d5e6f',
        slug: 'acme',
        roles: ['member', 'tenant_owner'],
        feature_flags: [],
        read_only: false,
        locale: 'en',
      })
    }
    // notification-api: the bell's unread count (the shell polls it while the page is visible).
    if (p === '/api/v1/notifications/unread-count') return json(res, 200, { count: 0 })
    // notification-api: the bell's push devices (the browser may refuse a subscription headless; the record is not asserted).
    if (p === '/api/v1/push-devices' && req.method === 'POST') return json(res, 201, { id: 'dev-1' })
    // IAM P-1 and P-27 for the banners: a paid workspace with free seats shows none.
    if (p === '/api/v1/tenants/7d3c1f9e-2b4a-4c6d-8e0f-1a2b3c4d5e6f') return json(res, 200, { name: 'Acme', status: 'active' })
    if (p === '/api/v1/tenants/7d3c1f9e-2b4a-4c6d-8e0f-1a2b3c4d5e6f/seat-usage') {
      return json(res, 200, { active_users: 3, pending_invitations: 0, licensed_seats: 10 })
    }
    // Usage & Metering UM-T1 for the quota banner (an owner is asked): a paid workspace with its LLM tokens well inside the
    // limit shows none. The shape is the service's UsageView (test/fixtures/contracts/commercial-usage-metering.swagger.json).
    // A 404 here would do for the shell, but the SDK's client aborts the connection after an error answer, which Chromium
    // reports as a failed request, and the dashboard contract counts those.
    if (p === '/api/v1/tenants/7d3c1f9e-2b4a-4c6d-8e0f-1a2b3c4d5e6f/usage') {
      return json(res, 200, {
        tenant_id: '7d3c1f9e-2b4a-4c6d-8e0f-1a2b3c4d5e6f',
        model_tier: 'standard',
        period: { kind: 'calendar_month', start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' },
        freshness: { as_of: '2026-12-21T12:00:00Z', ingest_lag_seconds: 5 },
        resources: {
          llm_tokens: {
            status: 'ok',
            used: 1_000,
            limit: 100_000,
            remaining: 99_000,
            unlimited: false,
            plan_quota: { used: 1_000, limit: 100_000 },
            addon: { balance_remaining: 0, capacity: 0, settled_this_period: 0, used: 0 },
            activation: { active: true, active_version: 1, entitlement_version: 1 },
          },
          api_requests: { status: 'ok', used: 10, limit: 100_000, remaining: 99_990, unlimited: false, rate_limit_rps: 50, sampled_at: '2026-12-21T12:00:00Z', activation: { active: true, active_version: 1, entitlement_version: 1 } },
        },
      })
    }
    // nginx's SPA rule: only extension-less paths are app routes; a missing file is 404.
    if (/^\/(api|otel|config|remotes|assets)(\/|$)/.test(p) || extname(p)) {
      const file = normalize(join(DIST, p))
      if (!file.startsWith(DIST) || !existsSync(file)) return send(res, 404, 'Not Found', 'text/plain')
      return send(res, 200, readFileSync(file), TYPES[extname(file)] ?? 'application/octet-stream')
    }
    return send(res, 200, readFileSync(join(DIST, 'index.html')), TYPES['.html']!)
  })

  // The operator deployment: the same dist/ and production headers at its own origin, a runtime config naming
  // auth.operatorRealm, and a manifest with the `operator` remote only. It makes no IAM call: every /api/ request
  // is recorded, and the tests assert there is none.
  const operatorEntryPath = `/remotes/${OPERATOR_REMOTE}/1.0.0/remoteEntry.js`
  const operatorIntegrity = `sha384-${createHash('sha384').update(OPERATOR_ENTRY).digest('base64')}`
  const operatorConfig = {
    ...runtimeConfig,
    auth: { ...runtimeConfig.auth, operatorRealm: OPERATOR_REALM, operatorClientId: OPERATOR_CLIENT },
  }
  const realOperator = operatorBuild()
  const realBillingOperator = billingOperatorBuild()
  const operatorManifest = {
    [OPERATOR_REMOTE]: realOperator
      ? { entry: `${realOperator.base}remoteEntry.js`, version: realOperator.version, ownerDomain: 'iam', integrity: realOperator.integrity }
      : { entry: operatorEntryPath, version: '1.0.0', ownerDomain: 'iam', integrity: operatorIntegrity },
    ...(realBillingOperator
      ? { [BILLING_OPERATOR]: { entry: `${realBillingOperator.base}remoteEntry.js`, version: realBillingOperator.version, ownerDomain: 'billing', integrity: realBillingOperator.integrity } }
      : {}),
  }
  operatorServer.on('request', async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', operator)
    const p = url.pathname
    if (p.startsWith('/otel/')) {
      state.otel.push({ path: p, body: await body(req) })
      return send(res, 204, '', 'text/plain')
    }
    if (p === '/csp-report') {
      state.cspReports.push(await body(req))
      return send(res, 204, '', 'text/plain')
    }
    if (p === '/config/runtime.json') return json(res, 200, operatorConfig)
    if (p === '/remotes/manifest.json') return json(res, 200, operatorManifest)
    if (!realOperator && p === operatorEntryPath) return send(res, 200, OPERATOR_ENTRY, TYPES['.js']!)
    const servedOperator = [realOperator, realBillingOperator].find((b) => b && p.startsWith(b.base))
    if (servedOperator) {
      const file = normalize(join(servedOperator.dir, p.slice(servedOperator.base.length)))
      if (!file.startsWith(servedOperator.dir) || !existsSync(file) || file.endsWith('.map')) return send(res, 404, 'Not Found', 'text/plain')
      return send(res, 200, readFileSync(file), TYPES[extname(file)] ?? 'application/octet-stream')
    }
    if (p.startsWith('/api/')) {
      state.operatorApi.push(p)
      // The real console reads on mount (GET /api/v1/operator/tenants): an empty 404 for it, a plain one for the stand-in.
      return realOperator ? json(res, 404, {}) : send(res, 404, 'Not Found', 'text/plain')
    }
    if (/^\/(otel|config|remotes|assets)(\/|$)/.test(p) || extname(p)) {
      const file = normalize(join(DIST, p))
      if (!file.startsWith(DIST) || !existsSync(file)) return send(res, 404, 'Not Found', 'text/plain')
      return send(res, 200, readFileSync(file), TYPES[extname(file)] ?? 'application/octet-stream')
    }
    return send(res, 200, readFileSync(join(DIST, 'index.html')), TYPES['.html']!)
  })

  idpServer.on('request', async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', idp)
    // CORS for the page that asked: the tenant app's origin, or the operator deployment's.
    const origin = [app, operator].find((o) => o === req.headers.origin) ?? app
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? 'content-type',
    }
    const redirect = (to: string) => {
      res.writeHead(302, { Location: to })
      res.end()
    }
    // Discovery, as Keycloak serves it (public, CORS for any origin). Another realm gets a 404 without CORS,
    // as Keycloak answers a missing realm.
    const discovery = /^\/realms\/([^/]+)\/\.well-known\/openid-configuration$/.exec(url.pathname)?.[1]
    if (discovery !== undefined && CLIENTS[discovery] !== undefined) {
      state.discoveries.push(discovery)
      const iss = `${idp}/realms/${discovery}`
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ issuer: iss, authorization_endpoint: `${iss}/protocol/openid-connect/auth`, token_endpoint: `${iss}/protocol/openid-connect/token` }))
    }
    const endpoint = /^\/realms\/([^/]+)\/protocol\/openid-connect\/(auth|token|logout)$/.exec(url.pathname)
    const realm = endpoint?.[1]
    if (!endpoint || realm === undefined || CLIENTS[realm] === undefined) {
      res.writeHead(404)
      return res.end()
    }
    const client = CLIENTS[realm]!
    const issuer = `${idp}/realms/${realm}`
    if (endpoint[2] === 'auth') {
      const q = url.searchParams
      const back = new URL(q.get('redirect_uri')!)
      back.searchParams.set('state', q.get('state')!)
      back.searchParams.set('iss', issuer)
      // A real Keycloak shows its login form unless prompt=none; here the user signs in at once.
      if (q.get('prompt') === 'none' && !sso.has(realm)) {
        back.searchParams.set('error', 'login_required')
        return redirect(back.href)
      }
      sso.add(realm)
      const code = randomBytes(12).toString('hex')
      codes.set(code, { redirectUri: q.get('redirect_uri')!, challenge: q.get('code_challenge')!, nonce: q.get('nonce')!, realm, clientId: q.get('client_id')! })
      back.searchParams.set('code', code)
      return redirect(back.href)
    }
    if (endpoint[2] === 'token') {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, cors)
        return res.end()
      }
      state.tokenRequests++
      const form = new URLSearchParams(await body(req))
      const reply = (status: number, data: unknown) => {
        res.writeHead(status, { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(data))
      }
      const g = codes.get(form.get('code') ?? '')
      codes.delete(form.get('code') ?? '')
      const verified =
        g &&
        g.realm === realm &&
        form.get('grant_type') === 'authorization_code' &&
        form.get('client_id') === client &&
        g.clientId === client &&
        g.redirectUri === form.get('redirect_uri') &&
        createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') === g.challenge
      if (!verified) return reply(400, { error: 'invalid_grant' })
      const now = Math.floor(Date.now() / 1000)
      return reply(200, {
        access_token: `at-${randomBytes(8).toString('hex')}`,
        id_token: jwt({ iss: issuer, aud: client, azp: client, sub: 'user-1', nonce: g.nonce, iat: now, auth_time: now, exp: now + 300, name: 'Ada Lovelace', email: EMAIL }),
        refresh_token: randomBytes(16).toString('hex'),
        expires_in: 300,
        refresh_expires_in: 28_800,
        token_type: 'Bearer',
      })
    }
    if (endpoint[2] === 'logout' && req.method === 'POST') {
      const fields = Object.fromEntries(new URLSearchParams(await body(req)))
      state.logouts.push({ ...fields, realm })
      sso.delete(realm)
      return redirect(fields.post_logout_redirect_uri ?? app)
    }
    res.writeHead(404)
    res.end()
  })

  return {
    app,
    operator,
    idp,
    close: () => new Promise<void>((resolve) => appServer.close(() => operatorServer.close(() => idpServer.close(() => resolve())))),
  }
}
