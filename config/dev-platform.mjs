// Dev server only: what CloudFront and the platform APIs provide in a real environment, as one
// connect-style middleware for Rsbuild's dev server (dev.setupMiddlewares).
// - /config/runtime.json and /remotes/manifest.json come from config/*.local.json (config/*.operator.local.json
//   when DEV_OPERATOR=1: the operator deployment).
// - The IAM endpoints the shell calls (PUB-1 tenant resolve, P-35 session context) are stubbed so
//   sign-in works against the local Keycloak realm. Set DEV_API_URL to proxy /api to a real API
//   instead; DEV_REALM picks the realm the stub resolves every identifier to (default
//   "tenant-bcbp", the local Keycloak realm).
// - /api/v1/{workflows,modules,starters,bpmn,connectors} go to the Workflow Definition Service at
//   DEV_DEFINITION_URL (default http://127.0.0.1:8090) with identity headers (DEV_DEFINITION_TENANT_ID, _USER_ID, _ROLES, _PLAN).
// - /api/v1/{search,answers,sections,extractions,retrieval-sets,classification,required-input-checks,artefacts,
//   generations,collections} go to Retrieval & Generation at DEV_LLM_URL (default http://127.0.0.1:8080) with identity
//   headers (DEV_LLM_TENANT_ID, _USER_ID, _ROLES, _DEPARTMENTS, _PLAN, _FEATURE_FLAGS, _RESIDENCY_MODE). Its
//   text/event-stream answers are piped, not buffered.
// - /otel accepts and drops telemetry.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { PlatformProblemTypes } from '@bcbp-solutions-fzc-llc/frontend-sdk/problem'
import { mockProblem } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'

function send(res, status, body, type = 'application/json') {
  res.statusCode = status
  res.setHeader('cache-control', 'no-cache')
  if (body === undefined) return res.end()
  res.setHeader('content-type', type)
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}

/** A problem response exactly as platform-gincommon writes it (the SDK's mockProblem), not a hand-built one. */
function sendProblem(res, type, extra) {
  const r = mockProblem(type, extra)
  void r.text().then((body) => send(res, r.status, body, r.headers.get('content-type') ?? 'application/problem+json'))
}

const DEFINITION_PATH = /^\/api\/v1\/(workflows|modules|starters|bpmn|connectors)(\/|$)/

const LLM_PATH =
  /^\/api\/v1\/(search|answers|sections|extractions|retrieval-sets|classification|required-input-checks|artefacts|generations|collections)(\/|$)/

// The headers a gateway sets after it has resolved the caller. A browser must never choose them: when the proxy adds
// identity headers, the ones the browser sent are dropped first (the others come from DEV_*_ env, or are not sent).
const IDENTITY_HEADER = /^x-(tenant-id|user-id|tenant-roles|departments|plan|feature-flags|residency-mode)$/

async function proxy(req, res, upstream, extraHeaders = {}) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  // Aborted when the browser closes the connection, so a cancelled stream stops upstream too.
  const abort = new AbortController()
  res.on('close', () => abort.abort())
  const r = await fetch(new URL(req.url, upstream), {
    method: req.method,
    headers: {
      ...Object.fromEntries(
        Object.entries(req.headers).filter(([k]) => k !== 'host' && !(Object.keys(extraHeaders).length && IDENTITY_HEADER.test(k))),
      ),
      ...extraHeaders,
    },
    ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
    signal: abort.signal,
  })
  res.statusCode = r.status
  // fetch has decoded the body: the upstream's length and encoding no longer describe it.
  r.headers.forEach((v, k) => {
    if (k !== 'content-length' && k !== 'content-encoding') res.setHeader(k, v)
  })
  if ((r.headers.get('content-type') ?? '').startsWith('text/event-stream') && r.body) {
    res.flushHeaders()
    Readable.fromWeb(r.body).on('error', () => res.end()).pipe(res)
    return
  }
  res.end(Buffer.from(await r.arrayBuffer()))
}

/** @param {string} root the project root (config/ lives there) */
export function devPlatformMiddleware(root) {
  const local = (file) => readFileSync(join(root, 'config', file), 'utf8')
  const upstream = process.env.DEV_API_URL
  const definitionUpstream = process.env.DEV_DEFINITION_URL ?? 'http://127.0.0.1:8090'
  const llmUpstream = process.env.DEV_LLM_URL ?? 'http://127.0.0.1:8080'
  const realm = process.env.DEV_REALM ?? 'tenant-bcbp'
  const billingMock = process.env.DEV_BILLING_MOCK
  // DEV_OPERATOR=1: the operator deployment's config and manifest (the `operator` remote only, on :5009).
  const operator = process.env.DEV_OPERATOR === '1' ? '.operator' : ''

  return (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname

    if (req.method === 'GET' && path === '/config/runtime.json') return send(res, 200, local(`runtime${operator}.local.json`))
    if (req.method === 'GET' && path === '/remotes/manifest.json') return send(res, 200, local(`remotes${operator}.local.json`))
    if (req.method === 'POST' && path.startsWith('/otel/')) return send(res, 204)
    if (!path.startsWith('/api/')) return next()

    // The Workflow Definition Service routes (the workflows remote). A gateway resolves the caller and sets the
    // identity headers; here they come from DEV_DEFINITION_* (the session's 'local-tenant' is not a UUID).
    if (DEFINITION_PATH.test(path)) {
      const headers = {
        'x-tenant-id': process.env.DEV_DEFINITION_TENANT_ID ?? '7ca648b2-b432-4744-884c-35fd556a310c',
        'x-user-id': process.env.DEV_DEFINITION_USER_ID ?? '4da18bde-7244-47ac-986c-665cd42caaaa',
        'x-tenant-roles': process.env.DEV_DEFINITION_ROLES ?? 'tenant_admin',
        'x-plan': process.env.DEV_DEFINITION_PLAN ?? 'pro',
      }
      proxy(req, res, definitionUpstream, headers).catch((e) => sendProblem(res, PlatformProblemTypes.ServiceUnavailable, { detail: String(e) }))
      return
    }
    // Retrieval & Generation. As above, the identity headers stand in for the gateway; without x-departments it
    // resolves no tender scope and answers 404. Its event streams are piped through (see proxy).
    if (LLM_PATH.test(path)) {
      const headers = {
        'x-tenant-id': process.env.DEV_LLM_TENANT_ID ?? '7ca648b2-b432-4744-884c-35fd556a310c',
        'x-user-id': process.env.DEV_LLM_USER_ID ?? '4da18bde-7244-47ac-986c-665cd42caaaa',
        'x-tenant-roles': process.env.DEV_LLM_ROLES ?? 'tenant_admin',
        'x-departments': process.env.DEV_LLM_DEPARTMENTS ?? '',
        'x-plan': process.env.DEV_LLM_PLAN ?? 'pro',
        'x-feature-flags': process.env.DEV_LLM_FEATURE_FLAGS ?? '',
        'x-residency-mode': process.env.DEV_LLM_RESIDENCY_MODE ?? '',
      }
      for (const k of Object.keys(headers)) if (headers[k] === '') delete headers[k]
      proxy(req, res, llmUpstream, headers).catch((e) => sendProblem(res, PlatformProblemTypes.ServiceUnavailable, { detail: String(e) }))
      return
    }
    if (upstream) {
      // The platform has no 502 problem type: an unreachable upstream answers 503, as a gateway would.
      proxy(req, res, upstream).catch((e) => sendProblem(res, PlatformProblemTypes.ServiceUnavailable, { detail: String(e) }))
      return
    }
    // Plan & Billing (mfe-billing): DEV_BILLING_MOCK, the remote's own mock (`npm run dev:mock` there, MOCK_PORT=8091
    // because :8090 is the Workflow Definition Service). Its tenant routes and the operator console's go to it.
    if (billingMock && (/^\/api\/v1\/tenants\/[^/]+\/(subscription|entitlements|usage|invoices|payment-methods|token-packs|token-addons|billing-contact)/.test(path) || path.startsWith('/api/v1/operator/'))) {
      proxy(req, res, billingMock).catch((e) => sendProblem(res, PlatformProblemTypes.ServiceUnavailable, { detail: String(e) }))
      return
    }
    if (path === '/api/v1/public/tenants/resolve') {
      const identifier = (url.searchParams.get('identifier') ?? '').trim()
      return send(res, 200, identifier ? { found: true, realm, strategy: 'dedicated' } : { found: false })
    }
    if (path === '/api/v1/me/session-context') {
      if (!/^Bearer \S+/.test(req.headers.authorization ?? '')) {
        return sendProblem(res, PlatformProblemTypes.Unauthorized)
      }
      return send(res, 200, {
        tenant_id: 'local-tenant',
        slug: realm.replace(/^tenant-/, ''),
        // The signup owner: tenant_owner without tenant_admin (IAM P-35). DEV_ROLES overrides it.
        roles: (process.env.DEV_ROLES ?? 'member,tenant_owner').split(','),
        feature_flags: [],
        // A cancelled workspace is read-only (IAM: P-35 read_only for exactly that state).
        read_only: process.env.DEV_TENANT_STATUS === 'cancelled',
      })
    }
    // IAM P-1 and P-27 for the banners. DEV_TENANT_STATUS picks the status: `trial` (days left),
    // `past_due` (the owner's payment banner), `cancelled` (read-only, with its end date).
    if (path === '/api/v1/tenants/local-tenant') {
      const status = process.env.DEV_TENANT_STATUS ?? 'active'
      const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString()
      return send(res, 200, {
        name: 'Local workspace',
        status,
        ...(status === 'trial' ? { trial_ends_at: days(14) } : {}),
        ...(status === 'cancelled' ? { read_only_until: days(30) } : {}),
      })
    }
    if (path === '/api/v1/tenants/local-tenant/seat-usage') {
      return send(res, 200, { active_users: 3, pending_invitations: 0, licensed_seats: 10 })
    }
    return sendProblem(res, PlatformProblemTypes.NotFound)
  }
}
