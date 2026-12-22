# Hosting without CloudFront (interim)

CloudFront is not available yet (expected next month). Until then the image serves the shell directly behind a load balancer or ingress, which must do the two CloudFront jobs the image does not: **one origin for every path** and **the security headers**. Everything here is undone when CloudFront arrives ([below](#when-cloudfront-arrives)).

## What replaces CloudFront

| CloudFront job (platform design §C3) | Until then |
|---|---|
| TLS | The load balancer or ingress terminates TLS |
| One origin: `/` the shell, `/remotes/dashboard/<version>/` the dashboard's files, `/remotes/tenders/<version>/` mfe-tender's files, `/remotes/drafting/<version>/`, `/remotes/workflows/<version>/`, `/remotes/billing/<version>/`, `/remotes/admin/<version>/` and `/remotes/me/<version>/` mfe-drafting's, mfe-workflow-designer's, mfe-billing's, mfe-admin's and mfe-me's (each once released), `/api/*` the gateway, `/otel/*` the collector, `/csp-report` the collector | The ingress routes the same path prefixes to those services; everything else goes to this image. nginx answers 404 for `/api`, `/otel`, `/csp-report` and missing `/remotes` files, so a routing mistake shows as a 404, never as `index.html` |
| CSP and `Reporting-Endpoints` | Mount [`nginx/security.d/csp.conf.example`](../nginx/security.d/csp.conf.example) as `/etc/nginx/security.d/csp.conf`, with this environment's Keycloak origin in `connect-src` **and `form-action`** (the global sign-out POSTs a form to it) |
| HSTS | Mount [`nginx/security.d/hsts.conf.example`](../nginx/security.d/hsts.conf.example) as `/etc/nginx/security.d/hsts.conf` (HTTPS-only hosts) |
| SPA rewrite, `nosniff`, `Referrer-Policy`, `X-Frame-Options`, COOP, CORP (`same-origin`), `Permissions-Policy`, Cache-Control, gzip | Already in the image (`nginx/default.conf`) |
| Edge cache | None: nginx serves every request. `/assets/` is `immutable`, so browsers still cache it |

Each environment also mounts its own `/config/runtime.json` and `/remotes/manifest.json` over the image's defaults (README § Production image). The `runtime.json` names that environment (`"environment": "dev"`, …; SDK alpha.6): one image serves every environment, and the smoke check below fails a file that names none or another.

## The dashboard: same origin (recommended) or its own

**Same origin.** The ingress routes `/remotes/dashboard/` to the dashboard's files. The manifest entry is `/remotes/dashboard/<version>/remoteEntry.js` with the integrity from the dashboard's `remote-manifest-entry.json`. The CSP example works unchanged. This is the layout CloudFront will have, so nothing changes for the dashboard later. mfe-tender follows the same pattern under `/remotes/tenders/`, with manifest key `tenders` and `ownerDomain: tender_management`; so do mfe-drafting (`/remotes/drafting/`, key `drafting`) and mfe-workflow-designer (`/remotes/workflows/`, key `workflows`), both `ownerDomain: portal`.

**Its own origin** (say `https://dashboard.<domain>`), only if path routing is impossible. All of these, or the dashboard does not load:

| Where | Change |
|---|---|
| `csp.conf` | Add the dashboard origin to `script-src`, `style-src`, `img-src`, `font-src` and `connect-src` |
| `runtime.json` | `remotes.allowedOrigins: ["https://dashboard.<domain>"]` |
| Manifest | An absolute `entry` on that origin |
| Dashboard responses | `Access-Control-Allow-Origin: <shell origin>` and `Cross-Origin-Resource-Policy: cross-origin` on every file (scripts, styles, fonts, images) |

## Live updates (Workflow's stream)

The browser opens `EventSource` on `GET /api/v1/stream?ticket=…` on the shell's origin (the shell itself does so once per page, from the main thread, only where its runtime flag `shell.llmNotifications` is `true`; the remotes' live-update clients open it too) (Workflow Stream Gateway; ticket minted with `POST /api/v1/stream/tickets`). The image serves no `/api`, so the proxy or edge that does must route that path to the Stream Gateway (the Gateway's Swagger carves it out of the standard gateway chain) and for it:

| Need | Why |
|---|---|
| No response buffering, no compression that holds frames | Frames must reach the browser at once; the gateway sends a `: keep-alive` comment every 15 s |
| Idle and response timeouts above 60 s (above 15 s at the least) | A cut stream is retried by the client, but a short timeout makes it drop all the time |
| The CSP needs no new origin | The stream is same-origin (`connect-src 'self'`), and the live-update client's `SharedWorker` is covered by `worker-src 'self'` |

## AI streams (Retrieval & Generation)

`/api/v1/{search, answers, sections, extractions, retrieval-sets, classification, required-input-checks, artefacts, generations, collections}` go to the gateway and on to Retrieval & Generation (R&G). Three of them answer a POST with `text/event-stream`: `/api/v1/answers`, `/api/v1/sections/drafts` and `/api/v1/artefacts/*/sections/*/regenerate`. For those:

| Need | Why |
|---|---|
| No response buffering, no compression that holds frames (R&G sends `X-Accel-Buffering: no`) | Text must reach the browser as it is generated |
| Idle timeout above 15 s (60 s recommended); a response timeout of at least 5 minutes | R&G sends a `: heartbeat` comment every 15 s while a stage is silent; a draft can run for minutes |
| `/api/v1/extractions` response timeout of at least 95 s | R-4 is synchronous JSON for up to 90 s |
| Time to first byte up to **45 s** on `/api/v1/sections/drafts` and `/api/v1/artefacts/*/sections/*/regenerate`, and up to 15 s on `/api/v1/answers` (R&G's stream deadlines are 40 s and 12 s; local p95 is about 5 s). The browser waits 45 s on the first two and 35 s on answers | R&G finishes admission, retrieval and the model's first token before it sends the headers |
| Nothing on the path may cut a request before the client does: response or first-byte timeouts at the edge and the gateway at least 50 s on the two draft routes | Otherwise the edge answers 504 while R&G is still producing a valid draft |

These figures are provisional until R&G's staging measurement (LLM-FE-Q16; R&G's own are local only, OQ-34). The 45 s and 35 s the browser waits are the drafting remote's (Frontend's LLM screen spec §7.2), not the shell's: the shell's `api.timeoutMs` stays 35 000 ms. No code change: the dev proxy already pipes streams and has no first-byte limit. The operator deployment routes only `/api/v1/operator/generations` to R&G (`docs/operator-deployment.md`).

## Entry URL for the sign-up app

The sign-up app (`mfe-signup`, `https://signup.<domain>/`) links to the shell's root, `https://app.<domain>/`, as its `auth.signInUrl`. The shell has no `/login` route: an anonymous visit on any path shows the sign-in page. The link must be `https`.

## Mounts

```bash
docker run -d -p 8080:8080 \
  -v "$PWD/runtime.json:/usr/share/nginx/html/config/runtime.json:ro" \
  -v "$PWD/manifest.json:/usr/share/nginx/html/remotes/manifest.json:ro" \
  -v "$PWD/csp.conf:/etc/nginx/security.d/csp.conf:ro" \
  -v "$PWD/hsts.conf:/etc/nginx/security.d/hsts.conf:ro" \
  ghcr.io/bcbp-solutions-fzc-llc/web-shell:<tag>
```

In Kubernetes, the same four files as ConfigMap volumes at those paths (`readOnlyRootFilesystem: true` works: nothing is written at start).

## Check it

```bash
SMOKE_BASE_URL=https://<host> SMOKE_MODE=live ENVIRONMENT=<dev|staging|prod> npm run test-smoke
```

`live` mode fails without the CSP (including the IdP in `form-action`), HSTS of at least a year, or `nosniff`, or when IAM P-35 is not routed (`GET /api/v1/me/session-context` without a token must be 401, never 404: trial workspaces with a slug never open without it), or when `POST /api/v1/answers` without a token is not 401 problem+json (R&G is not routed). The operator deployment runs with `SMOKE_OPERATOR=1` and checks `POST /api/v1/operator/generations/<id>/rematerialise` and `GET /api/v1/operator/tenants` instead (both 401), and checks the SPA rule, caching, integrity and the runtime files. Then sign in, open the dashboard, and sign out: the sign-out must reach Keycloak (the next sign-in asks for the password).

## When CloudFront arrives

1. Configure CloudFront's behaviours for the same paths and its response-headers policy (`platform-reactcommon` `examples/cloudfront`), with the IdP in `form-action`.
2. **Remove the `security.d` mounts.** CloudFront's CSP and this one would both be enforced, and a page must satisfy both.
3. Re-run `SMOKE_MODE=live` against the CloudFront host.
