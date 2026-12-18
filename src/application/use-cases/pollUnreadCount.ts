// The bell's unread count, asked again while the tab is visible (notification-api caches it, so it is cheap):
// at once, then every `intervalMs`, and at once when the tab becomes visible again. A failure keeps the last
// count and doubles the wait (up to `maxBackoffMs`), so an environment without notification-api is not hammered.
import type { UnreadCountSource } from '../../domain/repositories/notifications'

export interface PollOptions {
  intervalMs: number
  maxBackoffMs: number
  signal: AbortSignal
  onCount(count: number): void
  onError?(error: unknown): void
  /** Whether the tab is visible, and a way to hear when that changes (the bootstrap passes the page's). */
  visible(): boolean
  onVisibilityChange(listener: () => void): () => void
}

/** Starts the poll; it ends when `signal` aborts. */
export function pollUnreadCount(source: UnreadCountSource, o: PollOptions): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let wait = o.intervalMs
  let running = false
  const stop = () => {
    clearTimeout(timer)
    unlisten()
  }
  const schedule = () => {
    clearTimeout(timer)
    if (!o.signal.aborted) timer = setTimeout(tick, wait)
  }
  const tick = async () => {
    if (o.signal.aborted || running) return
    // A hidden tab asks nothing; the visibility change asks again.
    if (!o.visible()) return schedule()
    running = true
    try {
      o.onCount(await source.unreadCount(o.signal))
      wait = o.intervalMs
    } catch (error) {
      if (o.signal.aborted) return
      wait = Math.min(wait * 2, o.maxBackoffMs)
      o.onError?.(error)
    } finally {
      running = false
    }
    schedule()
  }
  function onVisibility() {
    if (o.visible()) void tick()
  }
  const unlisten = o.onVisibilityChange(onVisibility)
  o.signal.addEventListener('abort', stop, { once: true })
  void tick()
}
