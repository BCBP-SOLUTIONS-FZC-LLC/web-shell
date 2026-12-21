# ADR 0009: The shell's metrics are a domain contract implemented in infrastructure/telemetry/

**Status:** accepted · **Date:** 2026-12-21 · **Constitution:** Frontend Architecture Constitution 1.0 (Dependency Rules, Infrastructure Layer, Observability Standards) · **Standard:** Enterprise Platform Observability Standard (Tier 3)

## Context

The shell's first own metrics (four, `portal_web_shell_*`, [observability.md](../observability.md)) record signals that were log lines or nothing: workspace refusals, banner actions, Web Push operations, the seconds until the app is drawn. A failed API call is not among them: the SDK's Tier 1 `platform_web_http_client_failures_total{route}` counts every one, and the standard prefers the shared metric. (A first version had counters for failed P-35, P-1, P-27, UM-T1 and unread-count calls; they duplicated it and were removed.) They need the SDK's meters (`getServiceMeter`), which only `infrastructure/` and the composition root may import. The constitution lists `infrastructure/telemetry/` and says infrastructure implements contracts the domain defines.

The first version put them in `app/bootstrap/metrics.ts`: it worked, but it put an infrastructure adapter in the composition root and left the label vocabularies (refusal reasons, banner and action names) in the layer that draws them (V6).

## Decision

- The contract is `ShellMetrics` in `domain/repositories/shellMetrics.ts`: one method per measurement, every argument from a closed union (`RefusalReason`, `PushOperation`, `BannerName`, `ActionName`). The unions live in the domain (`rules/workspaceAccess.ts`, `rules/workspaceBanners.ts`) because they describe refusals and banners, not telemetry.
- The implementation is `infrastructure/telemetry/metrics.ts` (`createShellMetrics`), the only file that creates the shell's instruments, in the shell's Tier 3 namespace.
- The bootstrap creates it once after `initializeCore` and passes it to the callbacks it already has (the refusal paths, the loaders' `onError`, the push control, the render). The routes layer learns of it only as a plain callback prop (`onBannerAction`), so no layer above infrastructure imports the SDK or knows the metric names.
- Labels are closed sets and carry no user, tenant, path or error text; the inventory in `docs/observability.md` lists every metric, and `npm run metrics-check` (CI) refuses one that breaks the standard or is missing from it.

## Consequences

A new measurement is a method on the contract, an instrument in `metrics.ts`, an inventory row, and a call where the event happens. Tests replace the contract with a recording fake (`test/integration/bootstrap.test.tsx` fakes the SDK's meters to check the real call sites). Under v1's essential-only consent the metrics are recorded in the page and not exported ([observability.md](../observability.md)).

## Revisit

When a metric becomes shared with another `portal` service (Tier 2: it must be ratified into the registry first), or when the platform adds a telemetry port to the SDK.
