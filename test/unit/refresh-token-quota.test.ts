import { describe, expect, it, vi } from 'vitest'
import { refreshTokenQuota, type QuotaOptions } from '../../src/application/use-cases/refreshTokenQuota'
import type { TokenQuota, TokenQuotaSource } from '../../src/domain/repositories/tokenQuota'

const MIN = 5 * 60_000

function setup(answer: () => Promise<TokenQuota> = () => Promise.resolve({ status: 'ok' })) {
  const tokenQuota = vi.fn<TokenQuotaSource['tokenQuota']>(answer)
  const ctrl = new AbortController()
  let t = 1_000_000
  let visible = true
  let fire: (() => void) | undefined
  const unlisten = vi.fn()
  const o: QuotaOptions = {
    tenantId: 't-1',
    minGapMs: MIN,
    signal: ctrl.signal,
    onQuota: vi.fn(),
    onError: vi.fn(),
    now: () => t,
    visible: () => visible,
    onVisible: (l) => ((fire = l), unlisten),
  }
  return { source: { tokenQuota } as TokenQuotaSource, o, ctrl, tokenQuota, unlisten, advance: (ms: number) => (t += ms), hide: () => (visible = false), show: () => (visible = true), focus: () => fire!() }
}
const settle = () => new Promise((r) => setTimeout(r))

describe('refreshTokenQuota (WS-COM-8)', () => {
  it('asks at once, for the tenant, with the abort signal, and hands on the answer', async () => {
    const s = setup(() => Promise.resolve({ status: 'warning', used: 80, limit: 100 }))
    refreshTokenQuota(s.source, s.o)
    await settle()
    expect(s.tokenQuota).toHaveBeenCalledWith('t-1', s.ctrl.signal)
    expect(s.o.onQuota).toHaveBeenCalledWith({ status: 'warning', used: 80, limit: 100 })
  })

  it('asks again on a return to the tab only after the gap, and never from a hidden tab', async () => {
    const s = setup()
    refreshTokenQuota(s.source, s.o)
    await settle()
    s.advance(MIN - 1)
    s.focus()
    await settle()
    expect(s.tokenQuota).toHaveBeenCalledTimes(1)
    s.advance(1)
    s.hide()
    s.focus()
    await settle()
    expect(s.tokenQuota).toHaveBeenCalledTimes(1)
    s.show()
    s.focus()
    await settle()
    expect(s.tokenQuota).toHaveBeenCalledTimes(2)
  })

  it('counts the gap from the last ask, failed or not', async () => {
    const s = setup(() => Promise.reject(new Error('503')))
    refreshTokenQuota(s.source, s.o)
    await settle()
    s.advance(60_000)
    s.focus()
    await settle()
    expect(s.tokenQuota).toHaveBeenCalledTimes(1)
  })

  it('keeps going after a failure (a workspace not metered yet, the service down): says so, never throws', async () => {
    const s = setup(() => Promise.reject(new Error('TENANT_NOT_METERED')))
    refreshTokenQuota(s.source, s.o)
    await settle()
    expect(s.o.onQuota).not.toHaveBeenCalled()
    expect(s.o.onError).toHaveBeenCalledOnce()
    s.advance(MIN)
    s.focus()
    await settle()
    expect(s.tokenQuota).toHaveBeenCalledTimes(2)
  })

  it('does not ask twice at once', async () => {
    let release!: (q: TokenQuota) => void
    const s = setup(() => new Promise<TokenQuota>((r) => (release = r)))
    refreshTokenQuota(s.source, s.o)
    s.advance(MIN)
    s.focus()
    expect(s.tokenQuota).toHaveBeenCalledTimes(1)
    release({ status: 'ok' })
    await settle()
  })

  it('stops with the session: stops listening, and an answer that comes after the abort is dropped silently', async () => {
    let release!: (q: TokenQuota) => void
    const s = setup(() => new Promise<TokenQuota>((r) => (release = r)))
    refreshTokenQuota(s.source, s.o)
    s.ctrl.abort()
    expect(s.unlisten).toHaveBeenCalledOnce()
    release({ status: 'exceeded' })
    await settle()
    s.advance(MIN)
    s.focus()
    await settle()
    expect(s.tokenQuota).toHaveBeenCalledTimes(1)
  })

  it('does not report a failure that follows the abort, nor ask when already aborted', async () => {
    const s = setup(() => Promise.reject(new Error('aborted')))
    refreshTokenQuota(s.source, s.o)
    s.ctrl.abort()
    await settle()
    expect(s.o.onError).not.toHaveBeenCalled()
    const t = setup()
    t.ctrl.abort()
    refreshTokenQuota(t.source, t.o)
    await settle()
    expect(t.tokenQuota).not.toHaveBeenCalled()
  })

  it('works without an error handler', async () => {
    const s = setup(() => Promise.reject(new Error('x')))
    delete s.o.onError
    refreshTokenQuota(s.source, s.o)
    await settle()
    expect(s.tokenQuota).toHaveBeenCalledOnce()
  })
})
