// The quota banner's data (Usage & Metering UM-T1): asked once when the app is up, and again when the user comes back to
// the tab, at most every `minGapMs` (the spec's 5 minutes: WS-COM-8). Every failure keeps the last answer and shows
// nothing new: a workspace not metered yet (`404 TENANT_NOT_METERED`) and an unavailable service (`503`) are normal,
// and a banner is never worth a user-facing error. Only the owner and tenant admins ask: others get a 403.
import type { TokenQuota, TokenQuotaSource } from '../../domain/repositories/tokenQuota'

export interface QuotaOptions {
  tenantId: string
  minGapMs: number
  signal: AbortSignal
  onQuota(quota: TokenQuota): void
  /** A failed call (once per failure; the use case keeps going). */
  onError?(error: unknown): void
  now(): number
  /** Whether the tab is visible, and a way to hear when it becomes so (the bootstrap passes the page's). */
  visible(): boolean
  onVisible(listener: () => void): () => void
}

/** Asks now and on each return to the tab; it ends when `signal` aborts. */
export function refreshTokenQuota(source: TokenQuotaSource, o: QuotaOptions): void {
  let last = -Infinity
  let running = false
  const ask = async () => {
    if (o.signal.aborted || running) return
    running = true
    last = o.now()
    try {
      o.onQuota(await source.tokenQuota(o.tenantId, o.signal))
    } catch (error) {
      if (!o.signal.aborted) o.onError?.(error)
    } finally {
      running = false
    }
  }
  const unlisten = o.onVisible(() => {
    if (o.visible() && o.now() - last >= o.minGapMs) void ask()
  })
  o.signal.addEventListener('abort', unlisten, { once: true })
  void ask()
}
