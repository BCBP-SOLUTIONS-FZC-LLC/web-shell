// The shell's service worker: shows Web Push notifications from notification-api and opens the app when one is
// clicked. It caches nothing and intercepts no request. It is registered only after a user turns push on (the bell).
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Notification'
  const options = { data: { url: typeof data.url === 'string' ? data.url : '/' } }
  if (typeof data.body === 'string') options.body = data.body
  if (typeof data.tag === 'string') options.tag = data.tag
  event.waitUntil(self.registration.showNotification(title, options))
})

// Only a path or URL on this origin is opened; anything else opens the app's root.
function target(url) {
  try {
    const u = new URL(url, self.location.origin)
    return u.origin === self.location.origin ? u.href : self.location.origin + '/'
  } catch {
    return self.location.origin + '/'
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const href = target(event.notification.data && event.notification.data.url)
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if ('navigate' in w && 'focus' in w) return w.navigate(href).then((c) => (c ? c.focus() : undefined))
      }
      return self.clients.openWindow(href)
    }),
  )
})
