// The browser's side of Web Push: the service worker at /sw.js (the shell's, same origin: the CSP's
// `worker-src 'self'`), the notification permission and the push subscription. Implements PushBrowser.
import type { PushBrowser, PushSubscriptionInfo } from '../../domain/repositories/pushDevices'

const WORKER = '/sw.js'

/** A URL-safe base64 VAPID key as the bytes `pushManager.subscribe` wants. */
export function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64Url.length / 4) * 4, '=')
  const raw = atob(padded)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

const b64 = (buf: ArrayBuffer | null): string => {
  if (!buf) return ''
  let s = ''
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const webPushBrowser: PushBrowser = {
  supported: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  permission: () => ('Notification' in window ? Notification.permission : 'denied'),
  async subscribe(vapidPublicKey) {
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('notification permission was not granted')
    await navigator.serviceWorker.register(WORKER)
    const registration = await navigator.serviceWorker.ready
    const sub =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidPublicKey) }))
    const info: PushSubscriptionInfo = { endpoint: sub.endpoint, keys: { p256dh: b64(sub.getKey('p256dh')), auth: b64(sub.getKey('auth')) } }
    return info
  },
  async unsubscribe() {
    if (!('serviceWorker' in navigator)) return
    const registration = await navigator.serviceWorker.getRegistration(WORKER)
    await (await registration?.pushManager.getSubscription())?.unsubscribe()
  },
}
