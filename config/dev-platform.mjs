// Dev server only: what CloudFront and the platform APIs provide in a real environment, as one
// connect-style middleware for Rsbuild's dev server (dev.setupMiddlewares).
// - /config/runtime.json and /remotes/manifest.json come from config/*.local.json (config/*.operator.local.json
//   when DEV_OPERATOR=1: the operator deployment).
// - The IAM endpoints the shell calls (PUB-1 tenant resolve, P-35 session context) are stubbed so
//   sign-in works against the local Keycloak realm. Set DEV_API_URL to proxy /api to a real API
//   instead; DEV_REALM picks the realm the stub resolves every identifier to (default
//   "tenant-bcbp", the local Keycloak realm).
// - /otel accepts and drops telemetry.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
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

async function proxy(req, res, upstream) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const r = await fetch(new URL(req.url, upstream), {
    method: req.method,
    headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => k !== 'host')),
    ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
  })
  res.statusCode = r.status
  r.headers.forEach((v, k) => res.setHeader(k, v))
  res.end(Buffer.from(await r.arrayBuffer()))
}

/** @param {string} root the project root (config/ lives there) */
export function devPlatformMiddleware(root) {
  const local = (file) => readFileSync(join(root, 'config', file), 'utf8')
  const upstream = process.env.DEV_API_URL
  const realm = process.env.DEV_REALM ?? 'tenant-bcbp'
  // DEV_OPERATOR=1: the operator deployment's config and manifest (the `operator` remote only, on :5009).
  const operator = process.env.DEV_OPERATOR === '1' ? '.operator' : ''

  return (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname

    if (req.method === 'GET' && path === '/config/runtime.json') return send(res, 200, local(`runtime${operator}.local.json`))
    if (req.method === 'GET' && path === '/remotes/manifest.json') return send(res, 200, local(`remotes${operator}.local.json`))
    if (req.method === 'POST' && path.startsWith('/otel/')) return send(res, 204)
    if (!path.startsWith('/api/')) return next()

    if (upstream) {
      // The platform has no 502 problem type: an unreachable upstream answers 503, as a gateway would.
      proxy(req, res, upstream).catch((e) => sendProblem(res, PlatformProblemTypes.ServiceUnavailable, { detail: String(e) }))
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
