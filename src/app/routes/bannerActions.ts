// Where a workspace banner leads (Commercial spec §4.6: WS-COM-7, WS-COM-8, WS-COM-9, and the trial banner's Upgrade and
// the read-only notice's Reactivate of its "Shell surfaces" table). Every action points into Plan & Billing, so none
// is offered unless the `billing` remote is served here and the user holds the right the target screen needs
// (§4.5, UI hints only: Billing decides). No link is invented for a banner that has no action.
import { bannerName, type ActionName, type WorkspaceBanner } from '../../domain/rules/workspaceBanners'
import type { ShellKey } from '../../shared/i18n'

export interface BillingAccess {
  /** The `billing` remote is in this environment's manifest and not switched off. */
  served: boolean
  /** `manage:subscription`: buy seats and token add-ons (tenant admin, owner). */
  subscription: boolean
  /** `change:plan`: start a subscription, change plan, reactivate (owner). */
  plan: boolean
  /** `manage:payment-method`: the card (owner). */
  paymentMethod: boolean
}

export { bannerName }
export type { ActionName, BannerName } from '../../domain/rules/workspaceBanners'

export interface ActionSpec {
  name: ActionName
  label: ShellKey
  /** A router path under the workspace, with its query or hash. */
  to: string
}

export function bannerActions(banner: WorkspaceBanner, can: BillingAccess): ActionSpec[] {
  if (!can.served) return []
  switch (banner.kind) {
    case 'trial':
    case 'trial-ended':
      return can.plan ? [{ name: 'upgrade', label: 'app.banner.action.upgrade', to: '/billing/upgrade' }] : []
    case 'past-due':
      return can.paymentMethod ? [{ name: 'update_payment', label: 'app.banner.action.updatePayment', to: '/billing/invoices#payment' }] : []
    case 'seats-full':
      return can.subscription ? [{ name: 'buy_seats', label: 'app.banner.action.buySeats', to: '/billing/seats?buy=1' }] : []
    case 'quota':
      return [
        ...(can.subscription ? [{ name: 'buy_tokens' as const, label: 'app.banner.action.buyTokens' as const, to: '/billing/add-ons' }] : []),
        // A plan change is the owner's; a warning only needs the add-on.
        ...(banner.state === 'exceeded' && can.plan ? [{ name: 'upgrade' as const, label: 'app.banner.action.upgrade' as const, to: '/billing' }] : []),
      ]
    case 'ownerless':
      return []
  }
}

/** The read-only notice's action: the owner reactivates (the one Commercial control a read-only workspace keeps, COM-UX-12). */
export function readOnlyAction(can: BillingAccess): ActionSpec | undefined {
  return can.served && can.plan ? { name: 'reactivate', label: 'app.banner.action.reactivate', to: '/billing/invoices#reactivate' } : undefined
}
