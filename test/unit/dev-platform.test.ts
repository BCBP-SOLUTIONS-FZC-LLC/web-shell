// @vitest-environment node
// config/dev-platform.mjs: the dev server's stand-in for CloudFront and the IAM ports. Its PUB-1, P-35,
// P-1 and P-27 answers must map through the shell's own iam.ts, or local sign-in breaks.
import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { initializeCore } from '@bcbp-solutions-fzc-llc/frontend-sdk/core'
import { setRuntimeConfig } from '@bcbp-solutions-fzc-llc/frontend-sdk/config'
import { devPlatformMiddleware } from '../../config/dev-platform.mjs'
import { toSessionContext, toWorkspace, type ResolveResponse, type SessionContextResponse, toTenantStatus, type TenantResponse } from '../../src/infrastructure/api/iam'

const ROOT = join(import.meta.dirname, '../..')
let server: Server
let base: string
let nextCalls: number

async function start(): Promise<void> {
  const mw = devPlatformMiddleware(ROOT)
  server = createServer((req, res) =>
    mw(req, res, () => {
      nextCalls++
      res.statusCode = 299
      res.end('next')
    }),
  )
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  text: string
  json(): unknown
}

/** node:http, so a reply's headers and status are read exactly as sent. */
function get(path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request(new URL(path, base), { method: init.method ?? 'GET', headers: init.headers, agent: false }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, text, json: () => JSON.parse(text) }))
    })
    req.on('error', reject)
    req.end(init.body)
  })
}

beforeEach(async () => {
  nextCalls = 0
  vi.unstubAllEnvs()
  vi.stubEnv('DEV_API_URL', '')
})
afterEach(async () => {
  server?.closeAllConnections()
  await new Promise((r) => server?.close(r))
  vi.unstubAllEnvs()
})

describe('dev platform middleware', () => {
  it('DEV_OPERATOR=1 serves the operator deployment: the operator realm and the operator remotes (console and billing)', async () => {
    vi.stubEnv('DEV_OPERATOR', '1')
    await start()
    const runtime = (await get('/config/runtime.json')).json() as { auth: { operatorRealm: string; operatorClientId: string } }
    expect(runtime.auth).toMatchObject({ operatorRealm: 'bcbp-platform', operatorClientId: 'platform-web' })
    expect(Object.keys((await get('/remotes/manifest.json')).json() as object)).toEqual(['operator', 'billing-operator'])
  })

  it('serves the local runtime config and remote manifest uncached', async () => {
    await start()
    for (const [path, file] of [
      ['/config/runtime.json', 'runtime.local.json'],
      ['/remotes/manifest.json', 'remotes.local.json'],
    ] as const) {
      const r = await get(path)
      expect(r.status).toBe(200)
      expect(r.headers['cache-control']).toBe('no-cache')
      expect(r.json()).toEqual((await import(join(ROOT, 'config', file), { with: { type: 'json' } })).default)
    }
  })

  it('accepts and drops telemetry', async () => {
    await start()
    const r = await get('/otel/v1/traces', { method: 'POST', body: '{}' })
    expect(r.status).toBe(204)
  })

  it('resolves any identifier to the local realm, which iam.ts maps to a paid workspace', async () => {
    await start()
    const r = await get('/api/v1/public/tenants/resolve?identifier=ada%40bcbp.com')
    const body = r.json() as ResolveResponse
    expect(body).toEqual({ found: true, realm: 'tenant-bcbp', strategy: 'dedicated' })
    // iam.ts reads the paid-realm prefix from the runtime config: use the dev server's own.
    initializeCore({ serviceName: 'web-shell', domain: 'portal', environment: 'local' })
    setRuntimeConfig(JSON.parse(readFileSync(join(ROOT, 'config/runtime.local.json'), 'utf8')))
    expect(toWorkspace('bcbp', body)).toEqual({ realm: 'tenant-bcbp', trial: false, slug: 'bcbp' })

    const empty = await get('/api/v1/public/tenants/resolve?identifier=%20')
    expect(empty.json()).toEqual({ found: false })
  })

  it('honours DEV_REALM and DEV_ROLES', async () => {
    vi.stubEnv('DEV_REALM', 'tenant-acme')
    vi.stubEnv('DEV_ROLES', 'member')
    await start()
    const resolve = (await get('/api/v1/public/tenants/resolve?identifier=x')).json() as ResolveResponse
    expect(resolve.realm).toBe('tenant-acme')
    const ctx = (await get('/api/v1/me/session-context', { headers: { authorization: 'Bearer t' } })).json() as SessionContextResponse
    expect(ctx).toMatchObject({ slug: 'acme', roles: ['member'] })
  })

  it('answers the session context only with a bearer token, as the signup owner by default', async () => {
    await start()
    const anon = await get('/api/v1/me/session-context')
    expect(anon.status).toBe(401)
    expect(anon.headers['content-type']).toBe('application/problem+json')

    const r = await get('/api/v1/me/session-context', { headers: { authorization: 'Bearer token' } })
    const ctx = toSessionContext(r.json() as SessionContextResponse)
    expect(ctx).toMatchObject({ tenantId: 'local-tenant', slug: 'bcbp', roles: ['member', 'tenant_owner'], readOnly: false })
  })

  it('answers P-1 and P-27 for the banners: a paid workspace by default, DEV_TENANT_STATUS for the others', async () => {
    await start()
    expect(toTenantStatus((await get('/api/v1/tenants/local-tenant')).json() as TenantResponse)).toEqual({ name: 'Local workspace', status: 'active' })
    expect((await get('/api/v1/tenants/local-tenant/seat-usage')).json()).toEqual({ active_users: 3, pending_invitations: 0, licensed_seats: 10 })
    vi.stubEnv('DEV_TENANT_STATUS', 'trial')
    expect(toTenantStatus((await get('/api/v1/tenants/local-tenant')).json() as TenantResponse)).toMatchObject({ status: 'trial', trialEndsAt: expect.any(String) })
    vi.stubEnv('DEV_TENANT_STATUS', 'cancelled')
    expect(toTenantStatus((await get('/api/v1/tenants/local-tenant')).json() as TenantResponse)).toMatchObject({ status: 'cancelled', readOnlyUntil: expect.any(String) })
    // A cancelled workspace is read-only on P-35 too, so the notice and its date show in dev.
    const ctx = (await get('/api/v1/me/session-context', { headers: { authorization: 'Bearer t' } })).json() as SessionContextResponse
    expect(ctx.read_only).toBe(true)
  })

  it('answers other API paths 404 and passes non-API paths on', async () => {
    await start()
    expect((await get('/api/v1/tenders')).status).toBe(404)
    const page = await get('/t/bcbp/dashboard')
    expect(page.status).toBe(299)
    expect(nextCalls).toBe(1)
  })

  it('proxies /api to DEV_API_URL, body and headers included, and reports an unreachable upstream as 503 (the platform has no 502 problem type)', async () => {
    const seen: { method?: string; url?: string; auth?: string; body?: string } = {}
    const upstream = createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => (body += c))
      req.on('end', () => {
        Object.assign(seen, { method: req.method, url: req.url, auth: req.headers.authorization, body })
        res.setHeader('x-upstream', 'yes')
        res.statusCode = 201
        res.end('{"ok":true}')
      })
    })
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r))
    vi.stubEnv('DEV_API_URL', `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`)
    await start()

    const r = await get('/api/v1/tenders?x=1', { method: 'POST', headers: { authorization: 'Bearer t' }, body: '{"a":1}' })
    expect(r.status).toBe(201)
    expect(r.headers['x-upstream']).toBe('yes')
    expect(seen).toEqual({ method: 'POST', url: '/api/v1/tenders?x=1', auth: 'Bearer t', body: '{"a":1}' })

    upstream.closeAllConnections()
    await new Promise((res) => upstream.close(res))
    const down = await get('/api/v1/tenders')
    expect(down.status).toBe(503)
    expect(down.headers['content-type']).toBe('application/problem+json')
  })

  it('sends the Workflow Definition Service routes to DEV_DEFINITION_URL with identity headers, and leaves other API paths alone', async () => {
    const seen: Record<string, unknown> = {}
    const upstream = createServer((req, res) => {
      Object.assign(seen, { url: req.url, tenant: req.headers['x-tenant-id'], roles: req.headers['x-tenant-roles'], user: req.headers['x-user-id'] })
      res.statusCode = 200
      res.end('{"workflows":[]}')
    })
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r))
    vi.stubEnv('DEV_DEFINITION_URL', `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`)
    vi.stubEnv('DEV_DEFINITION_ROLES', 'tenant_owner')
    await start()

    const ok = await get('/api/v1/workflows?page=1')
    expect(ok.status).toBe(200)
    expect(seen).toMatchObject({ url: '/api/v1/workflows?page=1', roles: 'tenant_owner' })
    expect(String(seen.tenant)).toMatch(/^[0-9a-f-]{36}$/)
    expect(String(seen.user)).toMatch(/^[0-9a-f-]{36}$/)
    for (const path of ['/api/v1/modules', '/api/v1/starters', '/api/v1/bpmn/allowed-elements', '/api/v1/connectors/registry']) {
      expect((await get(path)).status, path).toBe(200)
    }
    // A path that only starts with the same letters is not a Definition route.
    expect((await get('/api/v1/workflows-other')).status).toBe(404)

    upstream.closeAllConnections()
    await new Promise((res) => upstream.close(res))
    expect((await get('/api/v1/workflows')).status).toBe(503)
  })
  it('sends the Retrieval & Generation routes to DEV_LLM_URL with identity headers and pipes event streams as they come', async () => {
    const seen: Record<string, unknown> = {}
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    let upstreamClosed = false
    const upstream = createServer((req, res) => {
      Object.assign(seen, { url: req.url, tenant: req.headers['x-tenant-id'], departments: req.headers['x-departments'], plan: req.headers['x-plan'], flags: req.headers['x-feature-flags'] })
      if (req.url?.startsWith('/api/v1/answers')) {
        res.on('close', () => (upstreamClosed = true))
        res.writeHead(200, { 'content-type': 'text/event-stream', 'content-length': '999' })
        res.write('event: delta\ndata: {"text":"hi"}\n\n')
        if (!req.url?.includes('hold')) void gate.then(() => res.end('event: done\ndata: {}\n\n'))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"ok":true}')
    })
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r))
    vi.stubEnv('DEV_LLM_URL', `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`)
    vi.stubEnv('DEV_LLM_DEPARTMENTS', '11111111-1111-1111-1111-111111111111:manager')
    await start()

    // JSON route: buffered, headers added, unset ones (flags) not sent.
    expect((await get('/api/v1/search', { method: 'POST', body: '{}', headers: { 'x-tenant-id': 'attacker', 'x-feature-flags': 'all' } })).status).toBe(200)
    expect(seen).toMatchObject({ url: '/api/v1/search', departments: '11111111-1111-1111-1111-111111111111:manager', plan: 'pro' })
    // A browser-sent identity header never reaches the upstream: the env's value, or none.
    expect(seen.flags).toBeUndefined()
    expect(String(seen.tenant)).not.toBe('attacker')
    expect(String(seen.tenant)).toMatch(/^[0-9a-f-]{36}$/)
    // Not an R&G route.
    expect((await get('/api/v1/searching')).status).toBe(404)

    // Stream route: the first frame reaches the client while the upstream is still open.
    await new Promise<void>((resolve, reject) => {
      const req = request(new URL('/api/v1/answers', base), { method: 'POST', agent: false }, (res) => {
        expect(res.headers['content-type']).toBe('text/event-stream')
        expect(res.headers['content-length']).toBeUndefined()
        let got = ''
        res.setEncoding('utf8')
        res.on('data', (c: string) => {
          got += c
          if (got.includes('event: delta')) {
            release()
          }
          if (got.includes('event: done')) resolve()
        })
        res.on('error', reject)
      })
      req.on('error', reject)
      req.end('{}')
    })

    // Closing the browser side stops the upstream request.
    upstreamClosed = false
    const second = request(new URL('/api/v1/answers?hold=1', base), { method: 'POST', agent: false }, (res) => {
      res.on('data', () => second.destroy())
      res.on('error', () => undefined)
    })
    second.on('error', () => undefined)
    second.end('{}')
    await vi.waitFor(() => expect(upstreamClosed).toBe(true))
    upstream.closeAllConnections()
    await new Promise((res) => upstream.close(res))
  })
})
