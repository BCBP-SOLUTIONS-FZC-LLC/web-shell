// The shell's own metrics: the Enterprise Platform Observability Standard's Tier 3, `portal_web_shell_*`
// (docs/observability.md). Only signals unique to the shell are here; what the SDK already measures for every page (remote
// loads, API calls, web vitals, uncaught errors: `platform_web_*`, Tier 1) is not repeated, and nothing is `platform_*`
// or a `portal` domain metric (the registry lists none). `domain`, `service` and `environment` are injected by the
// SDK; every label here has a closed set of values (no user, tenant, workspace, path or error text). A failed API call is
// not counted here either: `platform_web_http_client_failures_total{route}` (Tier 1) is that, for every route.
//
// Implements the domain's ShellMetrics. Created once the identity exists (after initializeCore) and handed to the
// bootstrap's callbacks (the refusal paths, the push control, the render, a banner click): the layers above it stay free of
// the SDK, and what was only a log line or nothing becomes a count an alert can use.
import { getServiceMeter } from '@bcbp-solutions-fzc-llc/frontend-sdk/metrics'
import type { ShellMetrics } from '../../domain/repositories/shellMetrics'

/** Creates the shell's instruments. Call after `initializeCore`: until then the SDK's meters record nothing. */
export function createShellMetrics(now: () => number = () => performance.now()): ShellMetrics {
  const meter = getServiceMeter()
  const refusals = meter.counter('portal_web_shell_workspace_refusals_total', 'Times the app was not shown because the workspace was refused or could not be checked, by reason.', ['reason'])
  const bannerActions = meter.counter('portal_web_shell_banner_actions_total', 'Clicks on an action of a workspace banner or the read-only notice, by banner and action.', ['banner', 'action'])
  const pushOperations = meter.counter('portal_web_shell_push_operations_total', 'Web Push turned on or off from the bell, by operation and outcome.', ['operation', 'outcome'])
  const ready = meter.histogram('portal_web_shell_ready_seconds', 'Seconds from the start of the page load until the app was drawn or a refusal screen replaced it, by outcome.', ['outcome'])
  let measured = false
  const done = (outcome: 'rendered' | 'refused') => {
    if (measured) return
    measured = true
    ready.record(now() / 1000, { outcome })
  }
  return {
    refused: (reason) => {
      refusals.add(1, { reason })
      done('refused')
    },
    rendered: () => done('rendered'),
    bannerAction: (banner, action) => bannerActions.add(1, { banner, action }),
    pushOperation: (operation, ok) => pushOperations.add(1, { operation, outcome: ok ? 'ok' : 'failed' }),
  }
}
