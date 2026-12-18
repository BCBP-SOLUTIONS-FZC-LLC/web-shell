// Web Push, opt-in (the bell's "Turn on push notifications"). The shell defines these ports; infrastructure
// implements them: api/pushDevices.ts (notification-api), push/webPush.ts (the browser), storage/pushDevice.ts.

/** A browser's push subscription, as notification-api registers it. */
export interface PushSubscriptionInfo {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

/** notification-api's push devices: `POST /api/v1/push-devices` and `DELETE /api/v1/push-devices/:id`. */
export interface PushDeviceApi {
  /** Registers this browser; returns the device id. */
  register(subscription: PushSubscriptionInfo, signal?: AbortSignal): Promise<string>
  unregister(id: string, signal?: AbortSignal): Promise<void>
}

/** The browser side: service worker, permission, subscription. */
export interface PushBrowser {
  supported(): boolean
  permission(): 'default' | 'granted' | 'denied'
  /** Asks for permission (only ever called after a click), registers the worker and subscribes. */
  subscribe(vapidPublicKey: string): Promise<PushSubscriptionInfo>
  /** Drops the browser's subscription, if any. */
  unsubscribe(): Promise<void>
}

/** The id notification-api gave this browser, kept for the signed-in session only. */
export interface PushDeviceStore {
  get(): string | undefined
  set(id: string): void
  clear(): void
}
