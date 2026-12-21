// The shell's own metrics (Enterprise Platform Observability Standard, Tier 3: portal_web_shell_*): which instruments
// exist, what each increment means, and that every label value is from a closed set.
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Call = { name: string; kind: 'counter' | 'histogram'; help: string; labels: readonly string[]; points: { v: number; labels?: Record<string, string> }[] }
const instruments = vi.hoisted(() => new Map<string, unknown>())
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/metrics', () => {
  const make = (kind: 'counter' | 'histogram') => (name: string, help: string, labels: readonly string[]) => {
    const call: Call = { name, kind, help, labels, points: [] }
    instruments.set(name, call)
    return kind === 'counter'
      ? { add: (v: number, l?: Record<string, string>) => call.points.push({ v, ...(l ? { labels: l } : {}) }) }
      : { record: (v: number, l?: Record<string, string>) => call.points.push({ v, ...(l ? { labels: l } : {}) }) }
  }
  return { getServiceMeter: () => ({ counter: make('counter'), histogram: make('histogram') }) }
})
const { createShellMetrics } = await import('../../src/infrastructure/telemetry/metrics')
const { refusalReason } = await import('../../src/domain/rules/workspaceAccess')

const get = (name: string) => instruments.get(name) as Call
beforeEach(() => instruments.clear())

describe('the instruments', () => {
  it('are the shell\'s Tier 3 metrics (portal_web_shell_*), counters ending in _total and the histogram in _seconds', () => {
    createShellMetrics()
    const all = [...instruments.values()] as Call[]
    expect(all.map((c) => c.name).sort()).toEqual([
      'portal_web_shell_banner_actions_total',
      'portal_web_shell_push_operations_total',
      'portal_web_shell_ready_seconds',
      'portal_web_shell_workspace_refusals_total',
    ])
    for (const c of all) {
      expect(c.name).toMatch(/^portal_web_shell_[a-z_]+$/)
      expect(c.name.endsWith(c.kind === 'counter' ? '_total' : '_seconds')).toBe(true)
      expect(c.help.length).toBeGreaterThan(20)
      // never a label the SDK injects, never an unbounded value
      for (const l of c.labels) expect(l).not.toMatch(/^(domain|service|environment)$|_id$|email|tenant|user|path|url|trace|session/)
    }
  })
})

describe('what each increment means', () => {
  it('a refusal counts its reason', () => {
    const m = createShellMetrics()
    m.refused('trial_expired')
    m.refused('wrong_workspace')
    expect(get('portal_web_shell_workspace_refusals_total').points).toEqual([
      { v: 1, labels: { reason: 'trial_expired' } },
      { v: 1, labels: { reason: 'wrong_workspace' } },
    ])
  })

  it('maps every IAM workspace state to a reason', () => {
    expect(refusalReason('trial-expired')).toBe('trial_expired')
    expect(refusalReason('tenant-unavailable')).toBe('tenant_unavailable')
    expect(refusalReason('member-paused')).toBe('member_paused')
    expect(refusalReason('no-access')).toBe('no_access')
  })

  it('counts a banner action, and a push operation by outcome', () => {
    const m = createShellMetrics()
    m.bannerAction('seats_full', 'buy_seats')
    m.pushOperation('enable', true)
    m.pushOperation('disable', false)
    expect(get('portal_web_shell_banner_actions_total').points).toEqual([{ v: 1, labels: { banner: 'seats_full', action: 'buy_seats' } }])
    expect(get('portal_web_shell_push_operations_total').points.map((p) => p.labels)).toEqual([
      { operation: 'enable', outcome: 'ok' },
      { operation: 'disable', outcome: 'failed' },
    ])
  })

  it('does not count a failed API call: the SDK\'s platform_web_http_client_failures_total does, by route', () => {
    createShellMetrics()
    expect([...instruments.keys()].filter((n) => /fail/.test(n))).toEqual([])
  })
})

describe('portal_web_shell_ready_seconds', () => {
  it('records the seconds since the page started when the app is drawn, once', () => {
    const m = createShellMetrics(() => 1_500)
    m.rendered()
    m.rendered()
    m.refused('no_access')
    expect(get('portal_web_shell_ready_seconds').points).toEqual([{ v: 1.5, labels: { outcome: 'rendered' } }])
  })

  it('records a page that ends in a refusal as "refused", once', () => {
    const m = createShellMetrics(() => 2_000)
    m.refused('load_failed')
    m.refused('no_access')
    m.rendered()
    expect(get('portal_web_shell_ready_seconds').points).toEqual([{ v: 2, labels: { outcome: 'refused' } }])
  })

  it('reads the page clock by default', () => {
    const m = createShellMetrics()
    m.rendered()
    const [p] = get('portal_web_shell_ready_seconds').points
    expect(p!.v).toBeGreaterThanOrEqual(0)
  })
})
