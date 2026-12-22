import { useState, type MouseEvent } from 'react'
import { useShellText, type ShellKey } from '../../shared/i18n'

/** Where a banner leads: its words, the router path and the link's address (for a new tab). */
export interface BannerAction {
  label: string
  to: string
  href: string
  /** What the action is, for the caller's count (a closed set the caller defines). */
  name?: string
}

/** One banner (the domain's WorkspaceBanner, by shape: widgets take their state as props) and its actions. */
export type BannerProps = (
  | { kind: 'trial'; days: number }
  | { kind: 'trial-ended' }
  | { kind: 'past-due' }
  | { kind: 'seats-full'; seats: number }
  | { kind: 'ownerless' }
  | { kind: 'quota'; state: 'warning'; percent: number }
  | { kind: 'quota'; state: 'exceeded' }
) & { actions?: readonly BannerAction[]; /** The banner as the caller counts it. */ name?: string }

function trialKey(days: number): ShellKey {
  return days === 0 ? 'app.banner.trialLastDay' : days === 1 ? 'app.banner.trialOneDay' : 'app.banner.trialDays'
}

/** The quota warning is the one banner the user can close: it comes back on the next page load, and "reached" never closes. */
const dismissible = (b: BannerProps) => b.kind === 'quota' && b.state === 'warning'

/** A modified click (a new tab) is the browser's; a plain one goes through the router. */
const plain = (e: MouseEvent) => !(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)

export function BannerActions({
  actions,
  banner,
  onNavigate,
  onAction,
}: {
  actions: readonly BannerAction[] | undefined
  banner?: string | undefined
  onNavigate(to: string): void
  onAction?(banner: string, action: string): void
}) {
  if (!actions || actions.length === 0) return null
  return (
    <>
      {actions.map((a) => (
        <a
          key={a.to}
          href={a.href}
          onClick={(e) => {
            if (!plain(e)) return
            e.preventDefault()
            if (banner !== undefined && a.name !== undefined) onAction?.(banner, a.name)
            onNavigate(a.to)
          }}
          className="ms-3 font-semibold underline underline-offset-2"
        >
          {a.label}
        </a>
      ))}
    </>
  )
}

/**
 * The workspace's state from IAM (spec §5.6) and Usage & Metering: trial days left, a payment problem (owner), all seats
 * used (owner, tenant admin), no owner (tenant admin), LLM tokens running out (owner, tenant admin). The actions they
 * point to (Commercial spec §4.6) are links into Plan & Billing, given by the caller: none is offered for one the user
 * may not take.
 */
export function WorkspaceBanners({
  banners,
  onNavigate,
  onAction,
}: {
  banners: readonly BannerProps[]
  onNavigate(to: string): void
  onAction?(banner: string, action: string): void
}) {
  const text = useShellText()
  const [closed, setClosed] = useState(false)
  return (
    <>
      {banners.map((b) => {
        if (dismissible(b) && closed) return null
        return (
          <div key={b.kind} role="status" className="bg-indigo-50 px-4 py-2 text-center font-sans text-sm text-indigo-950 shadow">
            {b.kind === 'trial'
              ? text(trialKey(b.days), { days: b.days })
              : b.kind === 'trial-ended'
                ? text('app.banner.trialEnded')
                : b.kind === 'past-due'
                  ? text('app.banner.pastDue')
                  : b.kind === 'seats-full'
                    ? text('app.banner.seatsFull', { seats: b.seats })
                    : b.kind === 'quota'
                      ? b.state === 'warning'
                        ? text('app.banner.quotaWarning', { percent: b.percent })
                        : text('app.banner.quotaExceeded')
                      : text('app.banner.ownerless')}
            <BannerActions actions={b.actions} banner={b.name} onNavigate={onNavigate} {...(onAction ? { onAction } : {})} />
            {dismissible(b) ? (
              <button type="button" onClick={() => setClosed(true)} className="ms-3 underline underline-offset-2">
                {text('app.banner.dismiss')}
              </button>
            ) : null}
          </div>
        )
      })}
    </>
  )
}
