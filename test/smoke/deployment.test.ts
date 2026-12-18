// Smoke tests of the served shell, as platform-reactcommon test/smoke/deployment.test.ts does for the
// web distribution: the document, the SPA rule, the runtime files validated by the SDK, the hashed
// assets and their integrity. GET only, against SMOKE_BASE_URL (test/smoke/README.md):
// - image: the nginx image on its own (.github/scripts/smoke-tests.sh). nginx's exact behaviour is
//   checked: 404 for missing API, config, remote and asset paths, Cache-Control per location, no maps.
// - live: a deployment behind CloudFront. The platform's security headers are checked too; the
//   gateway answers /api, so only "never index.html" is asserted there.
import { createHash } from 'node:crypto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { RuntimeConfigError, setRuntimeConfig, tryGetConfig } from '@bcbp-solutions-fzc-llc/frontend-sdk/config'
import { initializeCore } from '@bcbp-solutions-fzc-llc/frontend-sdk/core'
import { loadManifest } from '@bcbp-solutions-fzc-llc/frontend-sdk/mfe'
import { smokeenv } from './env'

const { baseUrl, mode, environment, environmentSet, operator } = smokeenv
const image = mode === 'image'

interface Fetched {
  url: string
  status: number
  headers: Headers
  body: Buffer
  text: string
}

/** GET `path` (resolved against `from`, default the base URL); never follows redirects. */
async function get(path: string, from: string = baseUrl): Promise<Fetched> {
  const url = new URL(path, from).href
  let res: Response
  try {
    res = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(20_000) })
  } catch (cause) {
    throw new Error(`GET ${url} failed: ${String((cause as Error)?.cause ?? cause)}`, { cause })
  }
  const body = Buffer.from(await res.arrayBuffer())
  return { url, status: res.status, headers: res.headers, body, text: body.toString('utf8') }
}

/** POST `path` with an empty JSON body and no token. */
async function post(path: string): Promise<Fetched> {
  const url = new URL(path, baseUrl).href
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(20_000) })
  } catch (cause) {
    throw new Error(`POST ${url} failed: ${String((cause as Error)?.cause ?? cause)}`, { cause })
  }
  const body = Buffer.from(await res.arrayBuffer())
  return { url, status: res.status, headers: res.headers, body, text: body.toString('utf8') }
}

const where = (r: Fetched, what = '') => `GET ${r.url}${what ? `: ${what}` : ''}`
const contentType = (r: Fetched) => r.headers.get('content-type') ?? ''
const cacheControl = (r: Fetched) => r.headers.get('cache-control') ?? ''
const JS = /^(text|application)\/(javascript|ecmascript|x-javascript)\b/i
const JSON_TYPE = /^application\/([a-z.+-]*\+)?json\b/i
const HTML = /^text\/html\b/i
const APP_ROOT = /<div id=["']?app\b/

function json(r: Fetched): unknown {
  try {
    return JSON.parse(r.text) as unknown
  } catch {
    throw new Error(`${where(r)} is not JSON: ${r.text.slice(0, 200)}`)
  }
}

function expectNoCache(r: Fetched): void {
  expect(cacheControl(r), where(r, 'Cache-Control')).toMatch(/\bno-(cache|store)\b/)
}

/** The <script> tags of the document; fails on an inline one (CSP script-src 'self'). */
function scripts(r: Fetched): { src: string; integrity: string | undefined }[] {
  const out: { src: string; integrity: string | undefined }[] = []
  for (const [, attrs = '', body = ''] of r.text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    expect(body.trim(), where(r, `inline script <script${attrs}>`)).toBe('')
    const attr = (name: string) =>
      new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs)?.slice(1).find(Boolean)
    const src = attr('src')
    expect(src, where(r, `<script${attrs}> has no src`)).toBeDefined()
    out.push({ src: src!, integrity: attr('integrity') })
  }
  return out
}

/** CSP directive → values. */
function directives(csp: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const part of csp.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/)
    if (name) out.set(name.toLowerCase(), values)
  }
  return out
}

/** /config/runtime.json validated by the SDK (schema and environment rules) and set as the page config. */
async function ensureConfig(): Promise<void> {
  if (tryGetConfig()) return
  initializeCore({ serviceName: 'web-shell-smoke', domain: 'portal', environment })
  const r = await get('/config/runtime.json')
  expect(r.status, where(r)).toBe(200)
  try {
    setRuntimeConfig(json(r) as Parameters<typeof setRuntimeConfig>[0])
  } catch (e) {
    if (e instanceof RuntimeConfigError) throw new Error(`${where(r)} fails the SDK's validation: ${e.message}`, { cause: e })
    throw e
  }
}

beforeAll(async () => {
  const r = await get('/').catch((e: unknown) => {
    throw new Error(`smoke: nothing answers at ${baseUrl} (${String(e)}). See test/smoke/README.md.`)
  })
  expect(r.status, where(r)).toBe(200)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe(`web-shell smoke (${mode}, ${baseUrl})`, () => {
  describe('the shell document', () => {
    it('GET / is index.html: the app root, uncached, every script external with its integrity', async () => {
      const r = await get('/')
      expect(r.status, where(r)).toBe(200)
      expect(contentType(r), where(r, 'Content-Type')).toMatch(HTML)
      expect(r.text, where(r)).toMatch(APP_ROOT)
      expectNoCache(r)
      const tags = scripts(r)
      expect(tags.length, where(r, 'external scripts')).toBeGreaterThan(0)
      for (const t of tags) expect(t.integrity, where(r, `<script src=${t.src}> integrity`)).toMatch(/^sha384-/)
      expect(r.text, where(r, 'inline event handler attribute')).not.toMatch(/<[^>]+\son[a-z]+\s*=/i)
      // Fonts and styles are self-hosted: the platform CSP allows no third-party origin.
      expect(r.text, where(r, 'third-party <link>/<script> origin')).not.toMatch(/<(link|script)\b[^>]*\b(href|src)=["']?(https?:)?\/\//i)
    })

    it.each(['/t/acme/dashboard', '/t/acme/dashboard/members', '/auth/callback?code=x&state=y'])(
      'the deep link %s is index.html, uncached (SPA rule)',
      async (path) => {
        const [index, r] = [await get('/'), await get(path)]
        expect(r.status, where(r)).toBe(200)
        expect(contentType(r), where(r, 'Content-Type')).toMatch(HTML)
        expect(r.text, where(r, 'body equals GET /')).toBe(index.text)
        expectNoCache(r)
      },
    )

    it("each script loads same-origin, as JavaScript, immutable, and matches its integrity", async () => {
      const doc = await get('/')
      for (const { src, integrity } of scripts(doc)) {
        const r = await get(src, doc.url)
        expect(new URL(r.url).origin, where(r, 'same origin')).toBe(new URL(baseUrl).origin)
        expect(r.status, where(r)).toBe(200)
        expect(contentType(r), where(r, 'Content-Type')).toMatch(JS)
        expect(cacheControl(r), where(r, 'Cache-Control')).toMatch(/\bimmutable\b/)
        const [alg, expected] = [integrity!.slice(0, 6), integrity!.slice(7)]
        expect(createHash(alg).update(r.body).digest('base64'), where(r, `integrity ${integrity}`)).toBe(expected)
        // Hidden source maps are deleted from the image.
        const map = await get(`${src}.map`, doc.url)
        expect(map.status, where(map)).toBeGreaterThanOrEqual(400)
      }
    })

    it.each(['/missing.0123456789abcdef.js', '/assets/missing.0123456789abcdef.js', '/image/missing.png'])(
      'a missing file (%s) is an error, not index.html',
      async (path) => {
        const r = await get(path)
        expect(r.status, where(r)).toBeGreaterThanOrEqual(400)
        expect(r.text, where(r)).not.toMatch(APP_ROOT)
        if (image) expect(r.status, where(r)).toBe(404)
      },
    )
  })

  describe('/api/*', () => {
    it('an unknown API path is never the SPA index.html', async () => {
      const r = await get('/api/does-not-exist')
      expect(r.status, where(r)).toBeGreaterThanOrEqual(400)
      expect(r.text, where(r)).not.toMatch(APP_ROOT)
      if (image) expect(r.status, where(r)).toBe(404)
    })

    // A trial workspace with a slug never opens without P-35 (its slug is checked against P-35's), so a
    // deployment without it would lock every such trial user out: P-35 must be routed. Without a token
    // the gateway refuses with 401; a 404 means the route or the service is missing.
    it.skipIf(image || operator)('IAM P-35 is deployed: GET /api/v1/me/session-context without a token is 401, never 404', async () => {
      const r = await get('/api/v1/me/session-context')
      expect(r.status, where(r, 'P-35 must be routed in every environment where trial users sign in')).toBe(401)
    })

    // Retrieval & Generation must be routed, and its stream route must answer as a gateway or service
    // would (a problem body), not with nginx's 404 page. The operator deployment (SMOKE_OPERATOR=1) routes
    // only /api/v1/operator/generations to R&G and must not let that prefix swallow IAM's operator routes.
    it.skipIf(image || operator)('R&G is routed: POST /api/v1/answers without a token is 401 problem+json, never 404', async () => {
      const r = await post('/api/v1/answers')
      expect(r.status, where(r, 'R&G must be routed')).toBe(401)
      expect(contentType(r), where(r, 'Content-Type')).toMatch(/^application\/problem\+json\b/i)
    })

    it.skipIf(image || !operator)(
      'the R&G operator prefix is routed: POST /api/v1/operator/generations/<id>/rematerialise without a token is 401, never 404',
      async () => {
        const r = await post('/api/v1/operator/generations/00000000-0000-0000-0000-000000000000/rematerialise')
        expect(r.status, where(r, 'the R&G operator prefix must be routed')).toBe(401)
      },
    )

    it.skipIf(image || !operator)('IAM operator routes are not swallowed by the R&G prefix: GET /api/v1/operator/tenants without a token is 401, never 404', async () => {
      const r = await get('/api/v1/operator/tenants')
      expect(r.status, where(r, 'only /api/v1/operator/generations may go to R&G')).toBe(401)
    })

    it.skipIf(!image).each(['/otel/v1/traces', '/csp-report', '/config/missing.json', '/remotes/missing/remoteEntry.js'])(
      'the image never answers %s with index.html',
      async (path) => {
        const r = await get(path)
        expect(r.status, where(r)).toBe(404)
        expect(r.text, where(r)).not.toMatch(APP_ROOT)
      },
    )
  })

  describe('/config/runtime.json', () => {
    it('is served uncached and passes the SDK runtime-config validation', async () => {
      const r = await get('/config/runtime.json')
      expect(r.status, where(r)).toBe(200)
      expect(contentType(r), where(r, 'Content-Type')).toMatch(JSON_TYPE)
      expectNoCache(r)
      await ensureConfig()
      expect(tryGetConfig()?.auth.clientId, where(r, 'auth.clientId')).toBeTruthy()
    })

    // One shell build serves every environment (SDK alpha.6): the page takes its identity's
    // environment from this file, so each deployment's file must name its own. This is the deploy
    // pipeline's check: run it against every environment with ENVIRONMENT set to the target.
    it.skipIf(image)("names the target environment (the deploy check: ENVIRONMENT=<target>)", async () => {
      expect(environmentSet, 'set ENVIRONMENT to the environment this deployment is (local, dev, test, staging, prod)').toBe(true)
      const r = await get('/config/runtime.json')
      const named = (json(r) as { environment?: string }).environment
      expect(named, where(r, 'runtime.json "environment" (missing: the shell would fall back to its build-time environment)')).toBeDefined()
      expect(named, where(r, `runtime.json "environment" must be the target, ${environment}`)).toBe(environment)
    })

    it.skipIf(!image)('the image ships no environment: each deployment writes its own', async () => {
      const r = await get('/config/runtime.json')
      expect((json(r) as { environment?: string }).environment, where(r, 'runtime.json "environment" in the image')).toBeUndefined()
    })
  })

  describe('/version.json', () => {
    it('is uncached and names the shell version', async () => {
      const r = await get('/version.json')
      expect(r.status, where(r)).toBe(200)
      expect(contentType(r), where(r, 'Content-Type')).toMatch(JSON_TYPE)
      expectNoCache(r)
      const v = json(r) as { version?: unknown }
      expect(typeof v.version === 'string' && v.version.length > 0, `${where(r)}: { "version": "…" }`).toBe(true)
    })
  })

  describe('/sw.js', () => {
    it('is the worker script, uncached: never index.html, and not cached by a CDN or the browser', async () => {
      const r = await get('/sw.js')
      expect(r.status, where(r)).toBe(200)
      expect(contentType(r), where(r, 'Content-Type')).toMatch(/javascript/)
      expectNoCache(r)
      expect(r.body.toString('utf8'), `${where(r)}: the worker, not the SPA fallback`).toContain("addEventListener('push'")
    })
  })

  describe('/remotes/manifest.json', () => {
    it('is uncached, every entry passes loadManifest, and each remoteEntry.js loads with its integrity', async () => {
      const r = await get('/remotes/manifest.json')
      expect(r.status, where(r)).toBe(200)
      expect(contentType(r), where(r, 'Content-Type')).toMatch(JSON_TYPE)
      expectNoCache(r)
      const raw = json(r)
      expect(typeof raw === 'object' && raw !== null && !Array.isArray(raw), `${where(r)} is a JSON object`).toBe(true)

      // loadManifest checks entries against the page's origin and remotes.allowedOrigins.
      await ensureConfig()
      const page = new URL('/', baseUrl)
      vi.stubGlobal('location', { href: page.href, origin: page.origin })
      const manifest = await loadManifest(r.url)
      const dropped = Object.keys(raw as object).filter((name) => !(name in manifest))
      expect(dropped, `${where(r)}: remotes loadManifest drops`).toEqual([])

      for (const [name, e] of Object.entries(manifest)) {
        const entry = await get(e.entry, page.href)
        expect(entry.status, `${name}: ${where(entry)}`).toBe(200)
        expect(contentType(entry), `${name}: ${where(entry, 'Content-Type')}`).toMatch(JS)
        if (e.integrity) {
          const [alg, expected] = [e.integrity.slice(0, 6), e.integrity.slice(7)]
          expect(createHash(alg).update(entry.body).digest('base64'), `${name}: integrity ${e.integrity}`).toBe(expected)
        }
      }
    })
  })

  describe('the image', () => {
    it.skipIf(!image).each(['/', '/t/acme/dashboard', '/config/runtime.json', '/assets/missing.js'])(
      'GET %s carries the baseline security headers and no server version',
      async (path) => {
        const r = await get(path)
        expect(r.headers.get('x-content-type-options'), where(r, 'X-Content-Type-Options')).toBe('nosniff')
        expect(r.headers.get('referrer-policy'), where(r, 'Referrer-Policy')).toBe('strict-origin-when-cross-origin')
        expect(r.headers.get('x-frame-options'), where(r, 'X-Frame-Options')).toBe('DENY')
        expect(r.headers.get('cross-origin-opener-policy'), where(r, 'Cross-Origin-Opener-Policy')).toBe('same-origin')
        expect(r.headers.get('cross-origin-resource-policy'), where(r, 'Cross-Origin-Resource-Policy')).toBe('same-origin')
        expect(r.headers.get('server') ?? '', where(r, 'Server')).not.toMatch(/\d/)
      },
    )

    it.skipIf(!image)('compresses scripts for clients that accept gzip', async () => {
      const doc = await get('/')
      const src = scripts(doc)[0]!.src
      const r = await fetch(new URL(src, baseUrl), { headers: { 'accept-encoding': 'gzip' } })
      expect(r.headers.get('content-encoding'), `GET ${src}: Content-Encoding`).toBe('gzip')
      expect(r.headers.get('vary') ?? '', `GET ${src}: Vary`).toMatch(/accept-encoding/i)
    })

    it.skipIf(!image).each(['/.git/config', '/.env', '/t/acme/.hidden'])('GET %s is 404, not index.html', async (path) => {
      const r = await get(path)
      expect(r.status, where(r)).toBe(404)
      expect(r.text, where(r)).not.toMatch(APP_ROOT)
    })

    it.skipIf(!image)('answers /healthz with ok', async () => {
      const r = await get('/healthz')
      expect(r.status, where(r)).toBe(200)
      expect(r.text.trim(), where(r)).toBe('ok')
    })

    it.skipIf(!image)('serves unhashed public files uncached', async () => {
      for (const path of ['/favicon.png', '/index.html']) {
        const r = await get(path)
        expect(r.status, where(r)).toBe(200)
        expectNoCache(r)
      }
    })
  })

  describe('a deployment', () => {
    it.skipIf(image).each(['/', '/t/acme/dashboard', '/config/runtime.json'])(
      'GET %s carries the platform security headers',
      async (path) => {
        const r = await get(path)
        const h = (n: string) => r.headers.get(n)
        const csp = h('content-security-policy')
        expect(csp, where(r, 'Content-Security-Policy (enforced)')).toBeTruthy()
        const d = directives(csp!)
        const script = d.get('script-src') ?? d.get('default-src')
        expect(script, where(r, 'CSP script-src')).not.toContain("'unsafe-inline'")
        expect(script, where(r, 'CSP script-src')).not.toContain("'unsafe-eval'")
        expect(d.get('require-trusted-types-for'), where(r, 'CSP require-trusted-types-for')).toEqual(["'script'"])
        expect(d.get('frame-ancestors'), where(r, 'CSP frame-ancestors')).toEqual(["'none'"])
        // SDK alpha.4 signs out globally with a form POST to the IdP's end-session endpoint: without
        // the IdP origin here the browser blocks it and the Keycloak SSO session stays alive.
        await ensureConfig()
        const idp = new URL(tryGetConfig()!.auth.idpOrigin).origin
        expect(d.get('form-action'), where(r, 'CSP form-action (the global sign-out POST)')).toContain(idp)
        expect(Number(/max-age=(\d+)/i.exec(h('strict-transport-security') ?? '')?.[1] ?? 0), where(r, 'HSTS')).toBeGreaterThanOrEqual(
          31_536_000,
        )
        expect(h('x-content-type-options'), where(r, 'X-Content-Type-Options')).toBe('nosniff')
      },
    )
  })
})
