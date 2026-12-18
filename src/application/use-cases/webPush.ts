// Web Push, only when the user opts in: enable asks the browser (permission, then a subscription with the
// environment's VAPID public key) and registers the device with notification-api; disable undoes both. The id
// is kept so a sign-out can remove it. Nothing here runs without a click.
import type { PushBrowser, PushDeviceApi, PushDeviceStore } from '../../domain/repositories/pushDevices'

/** `unsupported`: no service worker or Push API. `blocked`: the user denied permission. */
export type PushState = 'unsupported' | 'blocked' | 'off' | 'on'

export interface WebPush {
  state(): PushState
  /**
   * A device saved for another user (a sign-out the shell never saw, on a shared device) is dropped with its browser
   * subscription, so this user starts "off" and never inherits it. Never throws.
   */
  reconcile(): Promise<void>
  enable(signal?: AbortSignal): Promise<PushState>
  /** Removes the device from notification-api and the browser's subscription. Never throws: a sign-out waits on it. */
  disable(signal?: AbortSignal): Promise<void>
}

export function createWebPush(d: { api: PushDeviceApi; browser: PushBrowser; store: PushDeviceStore; vapidPublicKey: string; owner: string }): WebPush {
  const state = (): PushState => {
    if (!d.browser.supported()) return 'unsupported'
    if (d.browser.permission() === 'denied') return 'blocked'
    return d.store.get() !== undefined && d.store.owner() === d.owner && d.browser.permission() === 'granted' ? 'on' : 'off'
  }
  const foreign = () => d.store.get() !== undefined && d.store.owner() !== d.owner
  return {
    state,
    async reconcile() {
      if (!foreign()) return
      d.store.clear()
      await d.browser.unsubscribe().catch(() => {})
    },
    async enable(signal) {
      if (state() !== 'off') return state()
      // Never inherit a subscription: whatever the browser holds (another user's, or one notification-api no
      // longer knows) is dropped, so the endpoint registered below is new and belongs to this user alone.
      d.store.clear()
      await d.browser.unsubscribe().catch(() => {})
      const subscription = await d.browser.subscribe(d.vapidPublicKey)
      try {
        d.store.set(await d.api.register(subscription, signal), d.owner)
      } catch (error) {
        // Not registered: the browser keeps no subscription notification-api does not know.
        await d.browser.unsubscribe().catch(() => {})
        throw error
      }
      return state()
    },
    async disable(signal) {
      const id = d.store.get()
      d.store.clear()
      if (id !== undefined) await d.api.unregister(id, signal).catch(() => {})
      await d.browser.unsubscribe().catch(() => {})
    },
  }
}
