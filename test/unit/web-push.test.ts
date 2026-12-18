import { describe, expect, it, vi } from 'vitest'
import { createWebPush } from '../../src/application/use-cases/webPush'
import { toDeviceId } from '../../src/infrastructure/api/pushDevices'
import { keyBytes, webPushBrowser } from '../../src/infrastructure/push/webPush'
import type { PushBrowser } from '../../src/domain/repositories/pushDevices'

const sub = { endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } }

function setup(over: { supported?: boolean; permission?: 'default' | 'granted' | 'denied'; id?: string; owner?: string } = {}) {
  let id = over.id
  let owner = over.id === undefined ? undefined : (over.owner ?? 'u1')
  let permission = over.permission ?? 'default'
  const browser: PushBrowser = {
    supported: () => over.supported ?? true,
    permission: () => permission,
    subscribe: vi.fn(async () => ((permission = 'granted'), sub)),
    unsubscribe: vi.fn(async () => {}),
  }
  const api = { register: vi.fn(async () => 'dev-1'), unregister: vi.fn(async () => {}) }
  const store = {
    get: () => id,
    owner: () => owner,
    set: (v: string, o: string) => ((id = v), (owner = o)),
    clear: () => ((id = undefined), (owner = undefined)),
  }
  return { browser, api, store, push: createWebPush({ api, browser, store, vapidPublicKey: 'KEY', owner: 'u1' }) }
}

describe('createWebPush', () => {
  it('is unsupported, blocked, off or on by the browser and the saved device id', () => {
    expect(setup({ supported: false }).push.state()).toBe('unsupported')
    expect(setup({ permission: 'denied' }).push.state()).toBe('blocked')
    expect(setup().push.state()).toBe('off')
    expect(setup({ permission: 'granted', id: 'x' }).push.state()).toBe('on')
    expect(setup({ permission: 'default', id: 'x' }).push.state()).toBe('off')
  })

  it('on opt-in subscribes with the VAPID key, registers the device and keeps its id', async () => {
    const { push, browser, api, store } = setup()
    expect(await push.enable()).toBe('on')
    expect(browser.subscribe).toHaveBeenCalledWith('KEY')
    expect(api.register).toHaveBeenCalledWith(sub, undefined)
    expect(store.get()).toBe('dev-1')
  })

  it('never inherits a subscription: the browser\'s is dropped before a new one is made', async () => {
    const { push, browser } = setup()
    const order: string[] = []
    ;(browser.unsubscribe as ReturnType<typeof vi.fn>).mockImplementation(async () => void order.push('unsubscribe'))
    ;(browser.subscribe as ReturnType<typeof vi.fn>).mockImplementation(async () => (order.push('subscribe'), sub))
    await push.enable()
    expect(order).toEqual(['unsubscribe', 'subscribe'])
  })

  it('shows "off" for a device saved for another user, and reconcile drops it with the browser subscription', async () => {
    const { push, browser, store } = setup({ permission: 'granted', id: 'x', owner: 'someone-else' })
    expect(push.state()).toBe('off')
    await push.reconcile()
    expect(store.get()).toBeUndefined()
    expect(browser.unsubscribe).toHaveBeenCalledTimes(1)
    expect(await push.enable()).toBe('on')
    expect(store.owner()).toBe('u1')
  })

  it('leaves this user\'s own device alone on reconcile', async () => {
    const { push, browser, store } = setup({ permission: 'granted', id: 'x' })
    await push.reconcile()
    expect(store.get()).toBe('x')
    expect(browser.unsubscribe).not.toHaveBeenCalled()
  })

  it('asks nothing when it is already on, blocked or unsupported', async () => {
    const on = setup({ permission: 'granted', id: 'x' })
    expect(await on.push.enable()).toBe('on')
    const blocked = setup({ permission: 'denied' })
    expect(await blocked.push.enable()).toBe('blocked')
    expect(on.browser.subscribe).not.toHaveBeenCalled()
    expect(blocked.browser.subscribe).not.toHaveBeenCalled()
  })

  it('drops the browser subscription when notification-api refuses the device', async () => {
    const { push, browser, api, store } = setup()
    api.register.mockRejectedValue(new Error('503'))
    await expect(push.enable()).rejects.toThrow('503')
    expect(browser.unsubscribe).toHaveBeenCalled()
    expect(store.get()).toBeUndefined()
  })

  it('disable removes the device and the subscription, and never throws', async () => {
    const { push, browser, api, store } = setup({ permission: 'granted', id: 'dev-9' })
    api.unregister.mockRejectedValue(new Error('down'))
    browser.unsubscribe = vi.fn().mockRejectedValue(new Error('gone'))
    await expect(push.disable()).resolves.toBeUndefined()
    expect(api.unregister).toHaveBeenCalledWith('dev-9', undefined)
    expect(store.get()).toBeUndefined()
  })

  it('disable with no device only drops the subscription', async () => {
    const { push, browser, api } = setup()
    await push.disable()
    expect(api.unregister).not.toHaveBeenCalled()
    expect(browser.unsubscribe).toHaveBeenCalled()
  })
})

describe('toDeviceId, keyBytes and the browser seam', () => {
  it('reads id or device_id and refuses anything else', () => {
    expect(toDeviceId({ id: 'a' })).toBe('a')
    expect(toDeviceId({ device_id: 'b' })).toBe('b')
    expect(() => toDeviceId({ id: '' })).toThrow()
    expect(() => toDeviceId(null)).toThrow()
  })

  it('turns a URL-safe base64 key into bytes', () => {
    expect([...keyBytes('AQID')]).toEqual([1, 2, 3])
    expect([...keyBytes('-_8')]).toEqual([251, 255])
  })

  it('is unsupported without a service worker, and drops nothing then', async () => {
    expect(webPushBrowser.supported()).toBe(false)
    expect(webPushBrowser.permission()).toBe('denied')
    await expect(webPushBrowser.unsubscribe()).resolves.toBeUndefined()
  })
})
