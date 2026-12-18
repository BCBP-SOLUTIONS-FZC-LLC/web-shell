import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pollUnreadCount } from '../../src/application/use-cases/pollUnreadCount'
import { toUnreadCount } from '../../src/infrastructure/api/notifications'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const opts = (over: Partial<Parameters<typeof pollUnreadCount>[1]> = {}) => {
  const ctl = new AbortController()
  return { ctl, o: { intervalMs: 1000, maxBackoffMs: 4000, signal: ctl.signal, onCount: vi.fn(), onError: vi.fn(), visible: () => true, onVisibilityChange: (l: () => void) => (document.addEventListener('visibilitychange', l), () => document.removeEventListener('visibilitychange', l)), ...over } }
}

describe('pollUnreadCount', () => {
  it('asks at once, then every interval, and stops on abort', async () => {
    const unreadCount = vi.fn().mockResolvedValueOnce(3).mockResolvedValue(5)
    const { ctl, o } = opts()
    pollUnreadCount({ unreadCount }, o)
    await vi.advanceTimersByTimeAsync(0)
    expect(o.onCount).toHaveBeenLastCalledWith(3)
    await vi.advanceTimersByTimeAsync(1000)
    expect(o.onCount).toHaveBeenLastCalledWith(5)
    ctl.abort()
    await vi.advanceTimersByTimeAsync(5000)
    expect(unreadCount).toHaveBeenCalledTimes(2)
  })

  it('keeps the last count on a failure and doubles the wait up to the cap', async () => {
    const unreadCount = vi.fn().mockResolvedValueOnce(2).mockRejectedValue(new Error('down'))
    const { ctl, o } = opts()
    pollUnreadCount({ unreadCount }, o)
    await vi.advanceTimersByTimeAsync(0) // ok
    await vi.advanceTimersByTimeAsync(1000) // fail, next wait 2000
    expect(o.onError).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1999)
    expect(unreadCount).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1) // fail, next 4000
    await vi.advanceTimersByTimeAsync(4000) // fail, capped at 4000
    await vi.advanceTimersByTimeAsync(3999)
    expect(unreadCount).toHaveBeenCalledTimes(4)
    expect(o.onCount).toHaveBeenCalledTimes(1)
    ctl.abort()
  })

  it('asks nothing while the tab is hidden and asks again when it shows', async () => {
    let shown = false
    const unreadCount = vi.fn().mockResolvedValue(1)
    const { ctl, o } = opts({ visible: () => shown })
    pollUnreadCount({ unreadCount }, o)
    await vi.advanceTimersByTimeAsync(3000)
    expect(unreadCount).not.toHaveBeenCalled()
    shown = true
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(o.onCount).toHaveBeenCalledWith(1)
    ctl.abort()
  })
})

describe('toUnreadCount', () => {
  it('reads count or unread_count and refuses anything else', () => {
    expect(toUnreadCount({ count: 4 })).toBe(4)
    expect(toUnreadCount({ unread_count: 0 })).toBe(0)
    expect(() => toUnreadCount({ count: -1 })).toThrow()
    expect(() => toUnreadCount({ count: '3' })).toThrow()
    expect(() => toUnreadCount(null)).toThrow()
  })
})
