// Where each workspace banner leads (Commercial spec §4.6: WS-COM-7, 8, 9, the trial banner's Upgrade, the read-only
// notice's Reactivate), and to whom: never a link the user's role cannot use, never one into a remote that is not served.
import { describe, expect, it } from 'vitest'
import { bannerActions, bannerName, readOnlyAction, type BillingAccess } from '../../src/app/routes/bannerActions'
import type { WorkspaceBanner } from '../../src/domain/rules/workspaceBanners'

const none: BillingAccess = { served: true, subscription: false, plan: false, paymentMethod: false }
const admin: BillingAccess = { ...none, subscription: true }
const owner: BillingAccess = { ...admin, plan: true, paymentMethod: true }
const to = (b: WorkspaceBanner, can: BillingAccess) => bannerActions(b, can).map((a) => `${a.label} → ${a.to}`)

describe('bannerActions', () => {
  it('trial and trial ended: Upgrade to the owner (change:plan), to /billing/upgrade', () => {
    for (const b of [{ kind: 'trial', days: 3 }, { kind: 'trial-ended' }] as WorkspaceBanner[]) {
      expect(to(b, owner)).toEqual(['app.banner.action.upgrade → /billing/upgrade'])
      expect(to(b, admin)).toEqual([])
    }
  })

  it('past due: Update payment method to the owner (manage:payment-method), to the payment section of the invoices page', () => {
    expect(to({ kind: 'past-due' }, owner)).toEqual(['app.banner.action.updatePayment → /billing/invoices#payment'])
    expect(to({ kind: 'past-due' }, admin)).toEqual([])
  })

  it('seats full: Buy seats with one prefilled, to who may manage the subscription', () => {
    expect(to({ kind: 'seats-full', seats: 5 }, admin)).toEqual(['app.banner.action.buySeats → /billing/seats?buy=1'])
    expect(to({ kind: 'seats-full', seats: 5 }, none)).toEqual([])
  })

  it('quota: Buy tokens to admins and owners; the owner also gets Upgrade once the quota is reached, not on a warning', () => {
    const warning: WorkspaceBanner = { kind: 'quota', state: 'warning', percent: 85 }
    const exceeded: WorkspaceBanner = { kind: 'quota', state: 'exceeded' }
    expect(to(warning, admin)).toEqual(['app.banner.action.buyTokens → /billing/add-ons'])
    expect(to(warning, owner)).toEqual(['app.banner.action.buyTokens → /billing/add-ons'])
    expect(to(exceeded, admin)).toEqual(['app.banner.action.buyTokens → /billing/add-ons'])
    expect(to(exceeded, owner)).toEqual(['app.banner.action.buyTokens → /billing/add-ons', 'app.banner.action.upgrade → /billing'])
    expect(to(exceeded, none)).toEqual([])
  })

  it('ownerless has no action: the fix is with support, not in Plan & Billing', () => {
    expect(to({ kind: 'ownerless' }, owner)).toEqual([])
  })

  it('offers nothing where the billing remote is not served', () => {
    const notServed = { ...owner, served: false }
    for (const b of [{ kind: 'trial', days: 3 }, { kind: 'past-due' }, { kind: 'seats-full', seats: 5 }, { kind: 'quota', state: 'exceeded' }] as WorkspaceBanner[]) {
      expect(bannerActions(b, notServed)).toEqual([])
    }
    expect(readOnlyAction(notServed)).toBeUndefined()
  })
})

describe('readOnlyAction', () => {
  it('Reactivate for the owner (change:plan), to the reactivate section of the invoices page', () => {
    expect(readOnlyAction(owner)).toEqual({ name: 'reactivate', label: 'app.banner.action.reactivate', to: '/billing/invoices#reactivate' })
  })

  it('none for an admin or anyone else', () => {
    expect(readOnlyAction(admin)).toBeUndefined()
    expect(readOnlyAction(none)).toBeUndefined()
  })
})

describe('names for the count of a click (closed sets, so the metric\'s labels stay bounded)', () => {
  it('names each banner, and none for the one with no action', () => {
    expect(
      ([{ kind: 'trial', days: 1 }, { kind: 'trial-ended' }, { kind: 'past-due' }, { kind: 'seats-full', seats: 3 }, { kind: 'quota', state: 'warning', percent: 90 }, { kind: 'quota', state: 'exceeded' }, { kind: 'ownerless' }] as WorkspaceBanner[]).map(bannerName),
    ).toEqual(['trial', 'trial_ended', 'past_due', 'seats_full', 'quota_warning', 'quota_exceeded', undefined])
  })

  it('names each action', () => {
    const names = (b: WorkspaceBanner, can: BillingAccess) => bannerActions(b, can).map((a) => a.name)
    expect(names({ kind: 'trial', days: 1 }, owner)).toEqual(['upgrade'])
    expect(names({ kind: 'past-due' }, owner)).toEqual(['update_payment'])
    expect(names({ kind: 'seats-full', seats: 3 }, owner)).toEqual(['buy_seats'])
    expect(names({ kind: 'quota', state: 'exceeded' }, owner)).toEqual(['buy_tokens', 'upgrade'])
    expect(readOnlyAction(owner)?.name).toBe('reactivate')
  })
})
