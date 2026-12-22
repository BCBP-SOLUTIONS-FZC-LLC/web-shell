# Observability: web-shell under the Enterprise Platform Observability Standard

How the shell fits the platform's three metric tiers, what it emits, and how a metric is added. The standard's registry is platform-gincommon's `internal/obsregistry/registry.json`, synced into the SDK as `contracts/metric-registry.json` (58 metrics today: 50 Tier 1, 8 Tier 2; 6 approved, 52 proposed). The SDK enforces it whenever a metric is created; `npm run metrics-check` runs that same SDK check at build time over every metric `src/` creates, and adds the Inventory below.

## Identity and central labels

| | Value | Set by |
|---|---|---|
| `domain` | `portal` (registry vocabulary) | `initializeCore` in `src/app/bootstrap/bootstrap.tsx` |
| `service` | `web-shell` | same |
| `environment` | `local`, `dev`, `test`, `staging` or `prod` | the deployed `runtime.json` `environment` (SDK alpha.6), else build-time `PLATFORM_ENVIRONMENT` |
| Tier 3 prefix | `portal_web_shell_` | the SDK's `ServicePrefix` (`<domain>_<service>_`, snake_case) |

The SDK injects `domain`, `service` and `environment` into every data point (the standard's rule 8: instrumentation cannot omit or misspell them). Code never declares them as labels; `metrics-check` and the SDK both refuse it. Metrics export to the same-origin collector (`/otel/v1/metrics`, delta temporality, every 60 s); the platform's reference collector gateway also drops label keys outside the registry (platform-reactcommon `examples/collector`).

## Tiers for this shell

| Tier | Namespace | Who creates it here | How |
|---|---|---|---|
| 1 Platform shared | `platform_*` | **The SDK only.** The browser's Tier 1 metrics (`platform_web_*`: web vitals, remote loads, API client, errors) are proposed in platform-reactcommon (`docs/observability/tier1-ratification.md`) and record nothing until governance ratifies them and the SDK binds them | Nothing to do in this repo. App code never creates `platform_*` |
| 2 Domain shared | `portal_*` | Nothing: the registry has no `portal` domain metric, and none of the shell's four is shared with another `portal` service | `getDomainMeter().counter('<registry name>')`, only after governance adds it to the registry |
| 3 Service specific | `portal_web_shell_*` | The shell, in `src/infrastructure/telemetry/metrics.ts` (four metrics, see the Inventory) | `getServiceMeter().counter('portal_web_shell_<metric>_total', help, labels)` |

## Inventory

Metrics that web-shell's own code creates. `metrics-check` fails a metric in `src/` that this table does not list.

| Metric | Tier | Type | Labels | Meaning | Since |
|---|---|---|---|---|---|

| `portal_web_shell_workspace_refusals_total` | 3 | counter | `reason`: `trial_expired`, `tenant_unavailable`, `member_paused`, `no_access`, `load_failed`, `wrong_workspace` | Times the app was not shown because IAM refused the workspace (A6, A8), it could not be checked, or it is not this page's. One per refusal screen | Unreleased |
| `portal_web_shell_banner_actions_total` | 3 | counter | `banner`: `trial`, `trial_ended`, `past_due`, `seats_full`, `quota_warning`, `quota_exceeded`, `read_only`; `action`: `upgrade`, `update_payment`, `buy_seats`, `buy_tokens`, `reactivate` | Clicks on an action of a workspace banner or the read-only notice (the links into Plan & Billing; a new-tab click is not counted). The funnel from a warning to Plan & Billing | Unreleased |
| `portal_web_shell_push_operations_total` | 3 | counter | `operation`: `enable`, `disable`; `outcome`: `ok`, `failed` | Web Push turned on or off by the user in the bell. The shell's own removals (sign-out, expiry, refusal) are not counted | Unreleased |
| `portal_web_shell_ready_seconds` | 3 | histogram | `outcome`: `rendered`, `refused` | Seconds from the start of the page load (`performance.now()`) until the app was drawn or a refusal screen replaced it, once per page. A page that goes to sign-in records nothing | Unreleased |

All four are created in `src/infrastructure/telemetry/metrics.ts`, which implements the domain's `ShellMetrics` contract (`domain/repositories/shellMetrics.ts`), and handed to the bootstrap's existing callbacks, so no layer above infrastructure imports the SDK. Every label has a closed set of values (TypeScript unions in `domain/repositories/shellMetrics.ts`, `domain/rules/workspaceAccess.ts` and `domain/rules/workspaceBanners.ts`); none is a user, tenant, workspace, path or error text.

**Not counted here: failed API calls.** The SDK's Tier 1 `platform_web_http_client_failures_total{route, reason, mfe}` already counts every failed call by route (P-35 `/v1/me/session-context`, P-1 `/v1/tenants/:id`, P-27, UM-T1 `/v1/tenants/:id/usage`, `/v1/notifications/unread-count`, `/v1/push-devices`), so a shell counter for them would duplicate it (the standard: prefer the shared metric). The log events stay for the context the counter cannot carry. `ready_seconds` is not in the SDK's web vitals either: those are paint and interaction timings (`platform_web_vitals_seconds`), this is the moment the shell drew the app after sign-in and P-35; it is a candidate for a Tier 1 proposal if other shells need it.

**Export.** The instruments record in the page, but the exporter is consent-gated and v1 grants `essential` only (a recorded v1 decision), so under it **none of these metrics, nor the SDK's `platform_web_*`, leaves the browser**. They start flowing when a consent manager grants the category the exporter needs. Until then the alertable signals are the log events listed below. Also to confirm with the platform team: that the reference collector gateway keeps these Tier 3 label keys (it drops keys outside the registry).

The shell's other signals are SDK metrics (Tier 1, pending ratification) and logs:

| Signal | Kind | Where |
|---|---|---|
| `the app could not start` | essential error log | Alert `WebShellStartupFailures` (Loki, example rule): [runbook](runbook-startup-failure.md) |
| `session context unavailable` | warning log (each failed retry carries `attempt`) | LLD §11 |
| `session context refresh failed` | warning log: the focus refresh's P-35 failed; the page keeps its context | LLD §11 |
| `workspace status unavailable` | warning log (`what`: `tenant` for P-1, `seats` for P-27; no `what` when the load itself throws); the banners are skipped. Not logged for a request a sign-out aborted | LLD §11 |
| `manifest load failed` | error log | LLD §11 |
| `remote failed to render` with `mfe: web-shell` | error log from the SDK's `MFEErrorBoundary` around the shell's own routes (the SDK uses this text for every boundary) | LLD §7 |
| Remote loads, API calls, web vitals, uncaught errors | SDK logs and spans today; SDK Tier 1 metrics once ratified | platform-reactcommon `docs/observability/runbooks.md` |

## Everything goes through the SDK

Every log, metric and trace the shell produces leaves through `platform-reactcommon`'s SDK, and nothing else: `/logging` (`getLogger`, `initializeLogging`), `/metrics` (`getServiceMeter`, `getDomainMeter`, `initializeMetrics`, `startWebVitals`) and `/tracing` (`initializeTracing`; the `ApiClient` and `RemoteBoundary` make the spans). The SDK is where the identity (`domain`, `service`, `environment`), the consent gate, the redaction of tokens and query strings, the same-origin collector and the batching are decided, so a signal that bypasses it would escape all of them.

| Signal | The only path | Forbidden in `src/` |
|---|---|---|
| Logs | `getLogger()` (the SDK's console output in local and dev is its own) | `console.*`, `pino`, `winston`, `loglevel`, Sentry, Datadog, a hand-made `fetch` or beacon to `/otel` |
| Metrics | `getServiceMeter()` / `getDomainMeter()`, checked by `npm run metrics-check` | `@opentelemetry/*`, `prom-client`, `web-vitals` (the SDK's `startWebVitals` is the one), `navigator.sendBeacon` |
| Traces | the SDK's `ApiClient` and `RemoteBoundary` spans; `withSpan` / `getTracer` from `/tracing` if the shell ever needs its own | `@opentelemetry/*` |

**Enforced** by `eslint.config.js` for `src/` (`no-console` and `no-restricted-syntax` on imports, dynamic imports and re-exports of those packages, and on `navigator.sendBeacon`), by `metrics-check` for metrics (it also refuses the OpenTelemetry metrics API and `prom-client` in source), and by `test/unit/telemetry-rules.test.ts`, which lints a snippet for each rule so each is proven to fire. `scripts/` and `.github/scripts/` are Node tools, not the page, and may print. `@opentelemetry/api` stays in `package.json` only as the SDK's shared peer (Module Federation shares it as a singleton): `src/` never imports it.

**The one case the SDK cannot log:** no identity yet (`initializeCore` or the Trusted Types policy threw before it). The shell does not fall back to the console: `bootstrap()` calls the browser's own `reportError`, so the failure shows as an uncaught error (console and any listener on `window`), and the static unavailable page (`app/bootstrap/index.ts`) reports nothing itself. With an identity the SDK logs `the app could not start` as an essential error, and `reportError` is not called as well, so the alert counts it once.

## Adding a metric

1. **Is the meaning shared across domains** (IAM, Workflow, Billing, …)? Then it is Tier 1: propose it to observability governance (platform-gincommon registry) and let the SDK bind it. Do not create it here.
2. **Shared by several `portal` services** with identical semantics? Tier 2: get it ratified into the registry first (name, labels, allowed values, aggregation), then `getDomainMeter().counter(name)` / `.histogram(name)`.
3. **Otherwise** Tier 3:
   ```ts
   import { getServiceMeter } from '@bcbp-solutions-fzc-llc/frontend-sdk/metrics'
   const meter = getServiceMeter()
   const fallbacks = meter.counter('portal_web_shell_example_total', 'What one increment means.', ['outcome'])
   ```
   - counters end in `_total`, histograms in `_seconds`;
   - labels: snake_case, at most 8, never `domain`/`service`/`environment` (injected), never unbounded values (`user_id`, `email`, `tenant_id`, `request_id`, `event_id`, `session_id`, `trace_id`, `url`, `path`, … and any `*_id`, `*_email`, `*_ip`, `*_uuid`, `*_token`);
   - name and labels as literals (the check reads them);
   - add a row to the Inventory above, and any dashboard, alert or SLO that uses it to this file.
4. `npm run metrics-check`, then the usual gates.

## Dashboards, alerts, recording rules, SLOs, HPA

None are deployed from this repository: there is no Helm chart, Kubernetes manifest, dashboard or Prometheus rule file here. The platform's browser dashboards, alerts and SLOs for `platform_web_*` are proposed in platform-reactcommon (`monitoring/prometheus/platform-web.rules.yml`, `docs/observability/runbooks.md`). The one alert this repo defines is log-based (`WebShellStartupFailures`, [runbook](runbook-startup-failure.md)). The shell's own metrics are used like this (proposed; ops deploys, and none fires while the metrics are not exported, see the Inventory's note on consent):

| Use | Expression (Prometheus; the SDK adds `domain`, `service`, `environment`) | Runbook |
|---|---|---|
| Alert `WebShellWorkspaceRefusals`: a burst of refused workspaces (a trial expiring for many, an IAM change, a bad deploy) | `sum by (reason, environment) (increase(portal_web_shell_workspace_refusals_total{service="web-shell"}[15m])) > 20` for 10 minutes; warn at `reason=~"load_failed\|wrong_workspace"` (never a user state) | [refusal runbook](runbook-workspace-refusals.md) |
| Alert `WebShellSessionContextFailing`: P-35 failing for the shell's users | the SDK's Tier 1, once ratified and bound: `sum by (environment) (increase(platform_web_http_client_failures_total{mfe="web-shell", route="/v1/me/session-context"}[10m])) > 10` (the shell does not count failed API calls itself) | same |
| Recording rule `portal:web_shell_ready_seconds:p95` and the SLO "95 % of page loads draw the app within 4 s" | `histogram_quantile(0.95, sum by (le, environment) (rate(portal_web_shell_ready_seconds_bucket{service="web-shell", outcome="rendered"}[5m])))` | n/a |
| Dashboard "Web shell": refusals by reason, failed calls by route (the SDK's `platform_web_http_client_failures_total`), the ready-time percentiles, banner actions by banner and action (the commercial funnel), push on and off | the metrics above | n/a |
| HPA | none: the shell is static files behind nginx; nothing scales on these | n/a |

## Migration

No legacy or non-compliant metric: the four above are the first the shell has created, so there is nothing to emit in parallel or sunset. A rename of a metric listed above would follow the standard's compatibility period (old and new in parallel; dashboards, alerts, recording rules, SLOs, HPA moved; old one deprecated, then removed).
