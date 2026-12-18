// The browser's side of Web Push: the service worker at /sw.js (the shell's, same origin: the CSP's
// `worker-src 'self'`), the notification permission and the push subscription. Implements PushBrowser.
import type { PushBrowser, PushSubscriptionInfo } from '../../domain/repositories/pushDevices'

const WORKER = '/sw.js'

// The slice of the Trusted Types API used below (declared here: the layer rules allow no vendor type import).
interface ScriptUrlPolicy {
  createScriptURL(url: string): unknown
}
interface TrustedTypesApi {
  createPolicy?(name: string, rules: { createScriptURL(url: string): string }): ScriptUrlPolicy
}

/**
 * The CSP's `require-trusted-types-for 'script'` makes `serviceWorker.register` take a TrustedScriptURL. The SDK's
 * policy is not exported, so the shell makes its own under the name the CSP allows more than once
 * (`trusted-types platform-sdk ... 'allow-duplicates'`): it admits `/sw.js` and nothing else. Where the browser has
 * no Trusted Types the plain string is used. Replace this with the SDK's helper if it ever publishes one.
 */
let policy: ScriptUrlPolicy | undefined
function workerUrl(): string {
  const factory = (globalThis as { trustedTypes?: TrustedTypesApi }).trustedTypes
  if (!factory?.createPolicy) return WORKER
  const made = (policy ??= factory.createPolicy('platform-sdk', {
    createScriptURL: (url: string) => {
      if (url !== WORKER) throw new TypeError(`only ${WORKER} may be registered as a worker`)
      return url
    },
  }))
  return made.createScriptURL(WORKER) as string
}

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
    await navigator.serviceWorker.register(workerUrl())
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
