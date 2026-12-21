// The shell's own measurements (Enterprise Platform Observability Standard, Tier 3: `portal_web_shell_*`). The shell defines
// this contract; infrastructure/telemetry/metrics.ts implements it over the SDK's meters. Every argument is from a closed set,
// so no value is a user, tenant, path or error text. A failed API call is not measured here: the SDK's Tier 1
// `platform_web_http_client_failures_total{route}` counts every one, by route (P-35, P-1, P-27, UM-T1, the unread count).
import type { RefusalReason } from '../rules/workspaceAccess'
import type { ActionName, BannerName } from '../rules/workspaceBanners'

export type PushOperation = 'enable' | 'disable'

export interface ShellMetrics {
  /** The app was not shown. Also ends the page's `ready` measurement, once. */
  refused(reason: RefusalReason): void
  /** The app was drawn for the first time on this page. Ends the `ready` measurement, once. */
  rendered(): void
  bannerAction(banner: BannerName, action: ActionName): void
  pushOperation(operation: PushOperation, ok: boolean): void
}
