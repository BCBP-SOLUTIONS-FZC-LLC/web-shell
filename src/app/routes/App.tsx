// The signed-in shell. The bootstrap renders this only with an authenticated session, so there is
// no signed-out route here: sign-in screens are mounted by the bootstrap outside this tree.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import {
  MFEErrorBoundary,
  RemoteBoundary,
  useAppUpdate,
  useCurrentUser,
  useFeatureFlag,
  useHasPermission,
  useReadOnly,
  useRouteTemplate,
  useSessionContext,
  useSignOut,
  useWorkspace,
} from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { ADMIN_ENTRY, WORKFLOWS_ENTRY } from '../../domain/rules/permissions'
import type { SidebarPreferenceRepository } from '../../domain/repositories/sidebarPreference'
import { useShellText, type ShellKey } from '../../shared/i18n'
import { AppSidebar, type FrameLink } from '../../presentation/widgets/AppSidebar'
import { AppTopBar, type PushControl } from '../../presentation/widgets/AppTopBar'
import { AppError } from '../../presentation/widgets/AppError'
import { ContextUnavailable } from '../../presentation/widgets/ContextUnavailable'
import { ReadOnlyNotice } from '../../presentation/widgets/ReadOnlyNotice'
import { UpdateAvailable } from '../../presentation/widgets/UpdateAvailable'
import type { LlmUpdate } from '../../domain/rules/llmNotifications'
import { llmUpdateText } from './llmUpdateText'
import { WorkspaceBanners, type BannerProps } from '../../presentation/widgets/WorkspaceBanners'
import { bannerActions, bannerName, readOnlyAction, type ActionName, type BannerName, type BillingAccess } from './bannerActions'

/** The remote that renders the dashboard, as named in /remotes/manifest.json. */
export const DASHBOARD_REMOTE = 'dashboard'

/** The remote that renders the tender workspace (mfe-tender), as named in /remotes/manifest.json. */
export const TENDERS_REMOTE = 'tenders'

/** The remote that renders tender drafting (mfe-drafting), as named in /remotes/manifest.json. */
export const DRAFTING_REMOTE = 'drafting'

/** The remote that renders the workflow designer (mfe-workflow-designer), as named in /remotes/manifest.json. */
export const WORKFLOWS_REMOTE = 'workflows'

/** The remote that renders workspace administration (mfe-admin), as named in /remotes/manifest.json. */
export const ADMIN_REMOTE = 'admin'

/** The remote that renders the user's own account (mfe-me), as named in /remotes/manifest.json. */
export const ACCOUNT_REMOTE = 'me'
/** The remote that renders Plan & Billing (mfe-billing, `billing`), as named in /remotes/manifest.json. */
export const BILLING_REMOTE = 'billing'

/**
 * The runtime-config flag that turns the shell's sidebar off in an environment (`"flags": { "shell.frame": false }`),
 * e.g. while a remote that still draws its own frame is the only one served. On when absent.
 */
export const FRAME_FLAG = 'shell.frame'
/**
 * The runtime-config flag for mfe-drafting's tender routes (LLM spec §4.2, SH-2). Off when absent: the Drafting
 * sub-menu keeps the links to the remote's sample records. On, once mfe-drafting serves `/drafting/ask` and its tender
 * routes: the sub-menu is Overview and Ask only; sections, runs and approvals are reached from the tender's
 * deliverables, the workflow tickets and the bell.
 */
export const DRAFTING_TENDER_ROUTES_FLAG = 'shell.drafting.tenderRoutes'

/** The shell's own name in error logs and web-error metrics (the dashboard reports as `dashboard`). */
export const SHELL_MFE = 'web-shell'

function Loading({ children }: { children: string }) {
  return (
    <div className="flex h-full min-h-[60dvh] items-center justify-center bg-[#030d1b] font-sans text-white/80">
      {children}
    </div>
  )
}

/**
 * The dashboard remote reads the signed-in user and sign-out itself (useCurrentUser, useSignOut)
 * from the SDK this shell provides, so it gets no props.
 */
function Dashboard() {
  useRouteTemplate('/t/:slug/dashboard')
  const text = useShellText()
  return <RemoteBoundary remote={DASHBOARD_REMOTE} module="./App" fallback={<Loading>{text('app.loadingDashboard')}</Loading>} />
}

/**
 * The tenders remote (mfe-tender), under /t/<slug>/tenders/*. react-router-dom is not shared, so it
 * runs its own router under the same basename; it reads the user and sign-out from the SDK (its
 * props are optional), so it gets no props either.
 */
function Tenders() {
  useRouteTemplate('/t/:slug/tenders')
  const text = useShellText()
  return <RemoteBoundary remote={TENDERS_REMOTE} module="./App" fallback={<Loading>{text('app.loadingTenders')}</Loading>} />
}

/**
 * The drafting remote (mfe-drafting), under /t/<slug>/drafting/*, and the workflow designer
 * (mfe-workflow-designer), under /t/<slug>/workflows/*. Each runs its own router under the same basename
 * (react-router-dom is not shared) and reads the user and sign-out from the SDK, so neither gets props.
 */
function Drafting() {
  useRouteTemplate('/t/:slug/drafting')
  const text = useShellText()
  return <RemoteBoundary remote={DRAFTING_REMOTE} module="./App" fallback={<Loading>{text('app.loadingDrafting')}</Loading>} />
}

function Workflows() {
  useRouteTemplate('/t/:slug/workflows')
  const text = useShellText()
  return <RemoteBoundary remote={WORKFLOWS_REMOTE} module="./App" fallback={<Loading>{text('app.loadingWorkflows')}</Loading>} />
}

/**
 * Workspace administration (mfe-admin), under /t/<slug>/admin/*, and the user's own account (mfe-me),
 * under /t/<slug>/me/*. Each runs its own router under the same basename and reads the user, the
 * workspace, sign-out and permissions from the SDK, so neither gets props.
 */
function Admin() {
  useRouteTemplate('/t/:slug/admin')
  const text = useShellText()
  return <RemoteBoundary remote={ADMIN_REMOTE} module="./App" fallback={<Loading>{text('app.loadingAdmin')}</Loading>} />
}

function Billing() {
  useRouteTemplate('/t/:slug/billing')
  const text = useShellText()
  return <RemoteBoundary remote={BILLING_REMOTE} module="./App" fallback={<Loading>{text('app.loadingBilling')}</Loading>} />
}

function Account() {
  useRouteTemplate('/t/:slug/me')
  const text = useShellText()
  return <RemoteBoundary remote={ACCOUNT_REMOTE} module="./App" fallback={<Loading>{text('app.loadingAccount')}</Loading>} />
}

/** The sidebar's section links: the remote, its route and its label. Shown only when the remote is served. */
const SECTIONS: readonly { remote: string; to: string; label: ShellKey; needs?: 'workflows' }[] = [
  { remote: DASHBOARD_REMOTE, to: '/dashboard', label: 'app.frame.dashboard' },
  { remote: TENDERS_REMOTE, to: '/tenders', label: 'app.frame.tenders' },
  { remote: DRAFTING_REMOTE, to: '/drafting', label: 'app.frame.drafting' },
  { remote: WORKFLOWS_REMOTE, to: '/workflows', label: 'app.frame.workflows', needs: 'workflows' },
]

/** The update notice, with the SDK's update state (presentation takes it as props). */
function Update() {
  const update = useAppUpdate()
  return <UpdateAvailable available={update.available} onReload={() => update.reload()} />
}

/** What the workspace banners show (IAM P-1 and P-27, loaded by the bootstrap after render). */
export interface AppNotices {
  banners: readonly BannerProps[]
  /** RFC 3339: a cancelled workspace's read-only grace end. */
  readOnlyUntil?: string
  /** The workspace's name (P-1), for the sidebar. */
  workspaceName?: string
}

/** A value that changes after render (the bootstrap's store), read with useSyncExternalStore. */
export interface Live<T> {
  get(): T
  subscribe(listener: () => void): () => void
}

const noUnread: Live<number | undefined> = { get: () => undefined, subscribe: () => () => {} }
// One empty list, not a new one per read: a store whose value changes on every read loops useSyncExternalStore.
const NO_UPDATES: readonly LlmUpdate[] = []
const noUpdates: Live<readonly LlmUpdate[]> = { get: () => NO_UPDATES, subscribe: () => () => {} }
const NO_NOTICES: AppNotices = { banners: [] }
const noNotices: Live<AppNotices> = { get: () => NO_NOTICES, subscribe: () => () => {} }

/** The read-only notice, while P-35 says so or the page has seen a DENY_TENANT_READ_ONLY answer. */
function ReadOnly({
  until,
  can,
  basename,
  onNavigate,
  onAction,
}: {
  until: string | undefined
  can: BillingAccess
  basename: string | undefined
  onNavigate(to: string): void
  onAction?(banner: string, action: string): void
}) {
  const text = useShellText()
  const act = readOnlyAction(can)
  return useReadOnly() ? (
    <ReadOnlyNotice until={until} action={act ? { name: act.name, label: text(act.label), to: act.to, href: `${basename ?? ''}${act.to}` } : undefined}
      onNavigate={onNavigate}
      {...(onAction ? { onAction } : {})}
    />
  ) : null
}

/** What the user may do in Plan & Billing, for the banners' actions (Commercial spec §4.5). */
function useBillingAccess(served: boolean): BillingAccess {
  return {
    served,
    subscription: useHasPermission('manage', 'subscription'),
    plan: useHasPermission('change', 'plan'),
    paymentMethod: useHasPermission('manage', 'payment-method'),
  }
}

/**
 * react-router's navigate as the SDK's navigator uses it: a path under the basename, push or replace. The
 * same shape as `RouterNavigate` in infrastructure/federation/navigator.ts (routes may not import
 * infrastructure); the bootstrap passes this one to `shellNavigator`, so the compiler checks they agree.
 */
export type RouterNavigate = (to: string, o?: { replace?: boolean }) => void

/** A router path's section, its first segment: '/tenders/T-1?x' → '/tenders'. */
export function sectionOf(path: string): string {
  return /^\/[^/?#]*/.exec(path)?.[0] ?? '/'
}

/** A section as the routes match it: decoded (`/%61dmin` is `/admin`) and without case. */
function matchedSection(path: string): string {
  const section = sectionOf(path)
  try {
    return decodeURIComponent(section).toLowerCase()
  } catch {
    return section.toLowerCase() // a malformed escape: compared as written
  }
}

/** Whether two router paths are in the same section, compared as the routes match them. */
export function sameSection(a: string, b: string): boolean {
  return matchedSection(a) === matchedSection(b)
}

/** The address bar's path and query: what a remote's own router shows. */
const addressBar = () => window.location.pathname + window.location.search

/**
 * Hands the router's navigate to the bootstrap, which registers it as the SDK's navigator. Each remote runs
 * its own router, which does not see this one's navigation: a navigate() that stays in the section the
 * shell's routes show (`navigate('admin', '/t/acme/admin/users')` while `/admin/settings` shows) would keep
 * the same route element mounted, change the URL and leave the page. So such a move, once it has changed
 * the address bar's path or query, remounts the routes (`onVisit`), and the remote's router starts at the new
 * URL. A move to another section mounts that remote anyway; a move that changes nothing (the same path and
 * query, or a hash) remounts nothing, so a remote's state is not lost and a remote that navigates to where it
 * is cannot loop. A query change remounts too: a remote keeps a filter or tab in the query with its own
 * router, never with navigate() (LLD §4.5).
 *
 * Once the router is gone (App unmounted: a sign-out, a refusal screen, "Session ended" over a refusal), a
 * late navigate() does nothing: the screen that replaced the app stays, and no page load can start a
 * sign-in without a click. The next App (a new basename) registers its own navigator.
 */
export function RouterBridge({ onRouter, onVisit }: { onRouter: (navigate: RouterNavigate) => void; onVisit: () => void }) {
  const navigate = useNavigate()
  // The section the shell's routes show: a remount is needed only when that route element stays. The
  // navigator is registered again on each change (react-router's navigate changes with it anyway).
  const { pathname } = useLocation()
  // Set only on mount and unmount, never between two registrations, so a navigate() made while React swaps
  // one registration for the next still reaches the router.
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    onRouter((to, o) => {
      if (!mounted.current) return
      const before = addressBar()
      void navigate(to, o)
      if (addressBar() !== before && sameSection(to, pathname)) onVisit()
    })
  }, [navigate, onRouter, onVisit, pathname])
  return null
}

/** The CSS custom property remotes read for the notice stack's height. */
export const NOTICES_HEIGHT_VAR = '--shell-notices-height'

/**
 * The CSS custom property remotes read for the height of the shell's bar at the top of the page: the bar that
 * opens the sidebar on a narrow screen, `0px` on a wide one (the sidebar is beside the page then). Absent
 * while the frame is off.
 */
export const HEADER_HEIGHT_VAR = '--shell-header-height'

/**
 * The CSS custom property remotes read for the width of the shell's sidebar beside the page: its width on a
 * wide screen, `0px` on a narrow one (a drawer over the page then). Absent while the frame is off.
 */
export const SIDEBAR_WIDTH_VAR = '--shell-sidebar-width'
/** The "Oops!" heading of the screen shown when a remote cannot load (CSS `content`, from the text catalogue). */
const OOPS_VAR = '--shell-oops'
/** How long a sign-out waits for the push device to be removed. */
const PUSH_OFF_MS = 2_000

/**
 * Publishes a size of an element as a custom property on <html>, kept current by a ResizeObserver and window
 * resizes, and removed on unmount. Set through the CSSOM, which the platform CSP allows (no inline style).
 */
export function usePublishedSize(ref: RefObject<HTMLElement | null>, name: string, measure: (el: HTMLElement) => number) {
  useLayoutEffect(() => {
    const el = ref.current!
    const root = document.documentElement
    const publish = () => root.style.setProperty(name, `${measure(el)}px`)
    publish()
    // Every engine the shell supports has ResizeObserver (the browser suite runs all three). A breakpoint
    // can move an element in or out of the page's flow without resizing it: window resizes catch that.
    const observer = new ResizeObserver(publish)
    observer.observe(el)
    window.addEventListener('resize', publish)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', publish)
      root.style.removeProperty(name)
    }
  }, [ref, name, measure])
}

export const heightOf = (el: HTMLElement) => el.offsetHeight
/** The sidebar's width while it is beside the page; a drawer over it (fixed) takes no room. */
export const widthBeside = (el: HTMLElement) => (getComputedStyle(el).position === 'fixed' ? 0 : el.offsetWidth)

/**
 * Publishes the bottom notice stack's height as `--shell-notices-height` on <html> (0px when empty), so a
 * remote's fixed elements can end above it (`bottom: var(--shell-notices-height, 0px)`) instead of
 * sitting under it.
 */
function NoticeStack({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  usePublishedSize(ref, NOTICES_HEIGHT_VAR, heightOf)
  return (
    <div ref={ref} className="sticky bottom-0 z-40 flex flex-col">
      {children}
    </div>
  )
}

/**
 * The Admin sub-menu: the sections of mfe-admin this user may open (UI hints only: the remote and IAM
 * decide). The permissions mirror mfe-admin's own section rules.
 */
function useAdminSections(): readonly { id: string; to: string; label: ShellKey }[] {
  const readMembers = useHasPermission('read', 'members')
  const manageMembers = useHasPermission('manage', 'members')
  const manageSso = useHasPermission('manage', 'sso')
  const manageTenantSettings = useHasPermission('manage', 'tenant-settings')
  const manageDelegationPolicy = useHasPermission('manage', 'delegation-policy')
  const readAudit = useHasPermission('read', 'audit')
  const readKnowledgeCollections = useHasPermission('read', 'knowledge-collections')
  const members = readMembers || manageMembers
  return [
    { id: 'users', to: 'users', label: 'app.frame.admin.users' as const, ok: members },
    { id: 'departments', to: 'departments', label: 'app.frame.admin.departments' as const, ok: members },
    { id: 'groupMappings', to: 'group-mappings', label: 'app.frame.admin.groupMappings' as const, ok: manageSso },
    { id: 'settings', to: 'settings', label: 'app.frame.admin.settings' as const, ok: manageTenantSettings || manageDelegationPolicy },
    { id: 'audit', to: 'audit', label: 'app.frame.admin.audit' as const, ok: readAudit },
    // mfe-admin shows E9 to a tenant admin and an owner only: both rights, so a tender admin (who has the first) is not offered a page that refuses.
    { id: 'knowledge', to: 'knowledge', label: 'app.frame.admin.knowledge' as const, ok: readKnowledgeCollections && manageMembers },
  ].filter((i) => i.ok)
}

/**
 * The shell's frame (option A of the app-chrome handoff), a sidebar: the workspace with Switch workspace,
 * links to the served remotes, the Admin entry point for those who may administer the workspace, My account
 * and Sign out. On a narrow screen it is a drawer under a bar at the top. Its width beside the page is
 * published as `--shell-sidebar-width` and the bar's height as `--shell-header-height`, so a remote's fixed
 * elements can start beside or below them.
 *
 * A link is followed by this router. Each remote runs its own router, which does not see this one's
 * navigation, so a link to the section the user is in remounts the routes (`onVisit`): it opens that
 * section's start page instead of changing only the URL (§6.6d; a remote's navigate(): §4.5).
 */
function Frame({
  basename,
  remotes,
  workspaceName,
  onVisit,
  collapsed,
  onDrawerChange,
}: {
  basename: string | undefined
  remotes: ReadonlySet<string>
  workspaceName: string | undefined
  onVisit: () => void
  collapsed: boolean
  onDrawerChange: (open: boolean) => void
}) {
  const text = useShellText()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const workspace = useWorkspace()
  const mayAdminister = useHasPermission(ADMIN_ENTRY.action, ADMIN_ENTRY.resource)
  const mayReadWorkflows = useHasPermission(WORKFLOWS_ENTRY.action, WORKFLOWS_ENTRY.resource)
  const adminSections = useAdminSections()
  const mayReadBilling = useHasPermission('read', 'billing')
  const mayManageConnectors = useHasPermission('manage', 'connector-credentials')
  const draftingTenderRoutes = useFeatureFlag(DRAFTING_TENDER_ROUTES_FLAG, false)
  const topBar = useRef<HTMLDivElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  usePublishedSize(topBar, HEADER_HEIGHT_VAR, heightOf)
  usePublishedSize(sidebar, SIDEBAR_WIDTH_VAR, widthBeside)
  const inSection = (to: string) => sameSection(to, pathname)
  const link = (id: string, to: string, label: ShellKey): FrameLink => ({
    id,
    to,
    href: `${basename ?? ''}${to}`,
    label: text(label),
    current: inSection(to),
  })
  const adminLink = (): FrameLink => ({
    ...link(ADMIN_REMOTE, '/admin', 'app.frame.admin'),
    children: adminSections.map((a) => {
      const item = link(`${ADMIN_REMOTE}.${a.id}`, `/admin/${a.to}`, a.label)
      return { ...item, current: pathname === item.to || pathname.startsWith(`${item.to}/`) }
    }),
  })
  const billingLink = (): FrameLink => ({
    ...link(BILLING_REMOTE, '/billing', 'app.frame.billing'),
    children: ([['plan', '/billing', 'app.frame.billing.plan'], ['usage', '/billing/usage', 'app.frame.billing.usage'], ['seats', '/billing/seats', 'app.frame.billing.seats'], ['addons', '/billing/add-ons', 'app.frame.billing.addons'], ['invoices', '/billing/invoices', 'app.frame.billing.invoices'], ['history', '/billing/history', 'app.frame.billing.history']] as const).map(([id, to, label]) => {
      const item = link(`${BILLING_REMOTE}.${id}`, to, label)
      // "Plan" is /billing itself: current only on that exact path, so it is not lit on every sub-page.
      return { ...item, current: id === 'plan' ? pathname === '/billing' : pathname === to || pathname.startsWith(`${to}/`) }
    }),
  })
  // The Tenders sub-menu (the tabs mfe-tender used to show): "All tenders" is the list and its tender pages,
  // "Intake inbox" is /tenders/intake.
  const tendersLink = (s: (typeof SECTIONS)[number]): FrameLink => {
    const intake = link(`${TENDERS_REMOTE}.intake`, '/tenders/intake', 'app.frame.tenders.intake')
    const onIntake = pathname === intake.to || pathname.startsWith(`${intake.to}/`)
    const all = link(`${TENDERS_REMOTE}.all`, s.to, 'app.frame.tenders.all')
    return {
      ...link(s.remote, s.to, s.label),
      children: [
        { ...all, current: inSection(s.to) && !onIntake },
        { ...intake, current: onIntake },
      ],
    }
  }
  // The Workflows sub-menu (the tabs mfe-workflow-designer used to draw): "All workflows" is the list and its
  // workflow pages. Connectors is for those who may manage connector credentials, as the remote's own gate.
  // The Drafting sub-menu. With flag shell.drafting.tenderRoutes it is Overview and Ask (SH-2); until mfe-drafting serves
  // those routes it is the links the remote used to draw: Overview, and its sample section, run and approval.
  const draftingLink = (s: (typeof SECTIONS)[number]): FrameLink => {
    const under = (to: string) => pathname === to || pathname.startsWith(`${to}/`)
    const rows = draftingTenderRoutes
      ? [{ id: 'ask', to: '/drafting/ask', on: '/drafting/ask', label: 'app.frame.drafting.ask' as const }]
      : [
          { id: 'section', to: '/drafting/sections/sec-methodology?mode=draft', on: '/drafting/sections', label: 'app.frame.drafting.section' as const },
          { id: 'generation', to: '/drafting/generate/gen-tech-1', on: '/drafting/generate', label: 'app.frame.drafting.generation' as const },
          { id: 'approve', to: '/drafting/approve/apr-tech-1', on: '/drafting/approve', label: 'app.frame.drafting.approve' as const },
        ]
    const items = rows.map((i) => ({ ...link(`${DRAFTING_REMOTE}.${i.id}`, i.to, i.label), current: under(i.on) }))
    const overview = link(`${DRAFTING_REMOTE}.overview`, s.to, 'app.frame.drafting.overview')
    return {
      ...link(s.remote, s.to, s.label),
      children: [{ ...overview, current: inSection(s.to) && !items.some((item) => item.current) }, ...items],
    }
  }
  const workflowsLink = (s: (typeof SECTIONS)[number]): FrameLink => {
    const under = (to: string) => pathname === to || pathname.startsWith(`${to}/`)
    const items = [
      link(`${WORKFLOWS_REMOTE}.modules`, '/workflows/modules', 'app.frame.workflows.modules'),
      link(`${WORKFLOWS_REMOTE}.starters`, '/workflows/starters', 'app.frame.workflows.starters'),
      ...(mayManageConnectors ? [link(`${WORKFLOWS_REMOTE}.connectors`, '/workflows/connectors', 'app.frame.workflows.connectors')] : []),
    ].map((item) => ({ ...item, current: under(item.to) }))
    const all = link(`${WORKFLOWS_REMOTE}.all`, s.to, 'app.frame.workflows.all')
    return {
      ...link(s.remote, s.to, s.label),
      children: [{ ...all, current: inSection(s.to) && !items.some((item) => item.current) }, ...items],
    }
  }
  return (
    <AppSidebar
      topBarRef={topBar}
      sidebarRef={sidebar}
      collapsed={collapsed}
      onDrawerChange={onDrawerChange}
      links={SECTIONS.filter((s) => remotes.has(s.remote) && (s.needs !== 'workflows' || mayReadWorkflows)).map((s) => (s.remote === TENDERS_REMOTE ? tendersLink(s) : s.remote === DRAFTING_REMOTE ? draftingLink(s) : s.remote === WORKFLOWS_REMOTE ? workflowsLink(s) : link(s.remote, s.to, s.label)))}
      admin={mayAdminister && remotes.has(ADMIN_REMOTE) ? adminLink() : undefined}
      billing={mayReadBilling && remotes.has(BILLING_REMOTE) ? billingLink() : undefined}
      workspace={workspaceName ?? workspace?.slug}
      onNavigate={(to) => {
        // Another section mounts its remote anyway; the same section's remote is mounted again.
        if (inSection(to)) onVisit()
        navigate(to)
      }}
    />
  )
}

/** The bar across the top of the page on a wide screen: the user's menu. */
function FrameTopBar({
  basename,
  remotes,
  onVisit,
  onToggleSidebar,
  unread,
  updates,
  push,
}: {
  basename: string | undefined
  remotes: ReadonlySet<string>
  unread: number | undefined
  updates: readonly LlmUpdate[]
  push: PushControl | undefined
  onVisit: () => void
  onToggleSidebar: () => void
}) {
  const text = useShellText()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const user = useCurrentUser()
  const signOut = useSignOut()
  const adminSections = useAdminSections()
  const to = '/me'
  return (
    <AppTopBar
      onToggleSidebar={onToggleSidebar}
      unread={unread}
      updates={updates.map((u) => ({ id: u.id, text: llmUpdateText(u, text), to: u.link, href: `${basename ?? ''}${u.link}` }))}
      push={push}
      user={user}
      account={
        remotes.has(ACCOUNT_REMOTE)
          ? { id: ACCOUNT_REMOTE, to, href: `${basename ?? ''}${to}`, label: text('app.frame.account'), current: sameSection(to, pathname) }
          : undefined
      }
      settings={
        remotes.has(ADMIN_REMOTE) && adminSections.some((a) => a.id === 'settings')
          ? { id: `${ADMIN_REMOTE}.settings`, to: '/admin/settings', href: `${basename ?? ''}/admin/settings`, label: text('app.frame.settings'), current: sameSection('/admin/settings', pathname) }
          : undefined
      }
      onNavigate={(path) => {
        if (sameSection(path, pathname)) onVisit()
        navigate(path)
      }}
      // The push device is removed first: the SDK clears the shell's storage (and the token) on sign-out.
      onSignOut={() => {
        if (!push) return void signOut()
        // A sign-out never waits on notification-api for long: the removal is cut off, and the sign-out goes ahead.
        const ended = new Promise<void>((resolve) => setTimeout(resolve, PUSH_OFF_MS))
        void Promise.race([push.disable(AbortSignal.timeout(PUSH_OFF_MS)).catch(() => {}), ended]).then(() => signOut())
      }}
    />
  )
}

/**
 * The page's notices, stacked at the bottom so two never cover each other: the workspace banners with their links into
 * Plan & Billing (Commercial spec §4.6), the read-only notice and the context-unavailable one. Inside the router: a link
 * is a move in it, and a move into the section the user is in remounts the routes (a remote reads its URL once).
 */
function Notices({
  banners,
  readOnlyUntil,
  basename,
  billing,
  contextLoaded,
  onVisit,
  onBannerAction,
}: {
  banners: readonly BannerProps[]
  readOnlyUntil: string | undefined
  basename: string | undefined
  billing: boolean
  contextLoaded: boolean
  onVisit: () => void
  onBannerAction?: ((banner: BannerName, action: ActionName) => void) | undefined
}) {
  const text = useShellText()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const can = useBillingAccess(billing)
  const goTo = (path: string) => {
    if (sameSection(path, pathname)) onVisit()
    navigate(path)
  }
  // The names come from bannerActions.ts (closed sets), so the count's labels stay bounded.
  const count = (banner: string, action: string) => onBannerAction?.(banner as BannerName, action as ActionName)
  return (
    <NoticeStack>
      <WorkspaceBanners
        banners={banners.map((b) => ({ ...b, ...(bannerName(b) ? { name: bannerName(b)! } : {}), actions: bannerActions(b, can).map((a) => ({ name: a.name, label: text(a.label), to: a.to, href: `${basename ?? ''}${a.to}` })) }))}
        onNavigate={goTo}
        onAction={count}
      />
      <ReadOnly until={readOnlyUntil} can={can} basename={basename} onNavigate={goTo} onAction={count} />
      {contextLoaded ? null : <ContextUnavailable onReload={() => window.location.reload()} />}
    </NoticeStack>
  )
}

const NO_REMOTES: ReadonlySet<string> = new Set()

/**
 * Routes under /t/<slug>/ once the workspace has a slug (the SDK moves the URL there after
 * sign-in, from the session context); otherwise from the site root.
 */
export default function App({
  basename,
  onRouter,
  notices = noNotices,
  unread = noUnread,
  llmUpdates = noUpdates,
  push,
  onBannerAction,
  remotes = NO_REMOTES,
  sidebar,
}: {
  basename?: string
  onRouter?: (navigate: RouterNavigate) => void
  notices?: Live<AppNotices>
  /** The bell's unread count (notification-api); undefined until it is known. */
  unread?: Live<number | undefined>
  /** The AI updates of the bell (LLM spec H1), newest first; empty until the gateway delivers one. */
  llmUpdates?: Live<readonly LlmUpdate[]>
  /** Web Push opt-in (the bell): given when the environment has a VAPID key. Turned off on sign-out. */
  push?: PushControl
  /** Called when the user takes an action on a banner or the read-only notice (a metric: both names are closed sets). */
  onBannerAction?: (banner: BannerName, action: ActionName) => void
  /** The remotes this environment serves (the manifest's, less those switched off): the sidebar links to these. */
  remotes?: ReadonlySet<string>
  /** Where the sidebar's collapsed state is saved (the bootstrap's SDK storage); none keeps it for the page only. */
  sidebar?: SidebarPreferenceRepository
}) {
  const text = useShellText()
  const context = useSessionContext()
  const { banners, readOnlyUntil, workspaceName } = useSyncExternalStore(notices.subscribe, notices.get, notices.get)
  const unreadCount = useSyncExternalStore(unread.subscribe, unread.get, unread.get)
  const updates = useSyncExternalStore(llmUpdates.subscribe, llmUpdates.get, llmUpdates.get)
  const frame = useFeatureFlag(FRAME_FLAG, true)
  // Bumped by a move into the section the user is in (a sidebar link, or a remote's navigate()): the routes are
  // keyed by it, so that remote mounts afresh at the new URL (Frame, RouterBridge).
  const [visit, setVisit] = useState(0)
  const remount = useCallback(() => setVisit((v) => v + 1), [])
  // While the narrow-screen drawer is open the page behind it is inert: Tab stays in the drawer.
  const [drawerOpen, setDrawerOpen] = useState(false)
  // The sidebar's collapsed state: the sidebar's own button and the top bar's menu button both change it; the choice is saved.
  const [collapsed, setCollapsedState] = useState(() => sidebar?.collapsed() ?? false)
  const setCollapsed = useCallback(
    (c: boolean) => {
      setCollapsedState(c)
      sidebar?.setCollapsed(c)
    },
    [sidebar],
  )
  // The shell's own screens in an error boundary (the SDK's): a render error is logged and counted
  // under `web-shell` and replaced by AppError instead of a blank page. The remote has its own
  // (RemoteBoundary), so a remote's error never reaches this one.
  return (
    <MFEErrorBoundary mfe={SHELL_MFE} fallback={(e) => <AppError reference={e.traceId ?? e.requestId} onRetry={e.retry} />}>
      <BrowserRouter {...(basename ? { basename } : {})}>
        {onRouter ? <RouterBridge onRouter={onRouter} onVisit={remount} /> : null}
        {/* The sidebar beside the page on a wide screen (a bar and a drawer on a narrow one), then the page: the
            remote's routes and, under them, the notices. */}
        <div className="min-h-screen lg:flex!">
          {frame ? <Frame basename={basename} remotes={remotes} workspaceName={workspaceName} onVisit={remount} collapsed={collapsed} onDrawerChange={setDrawerOpen} /> : null}
          <div className="shell-page flex min-h-screen min-w-0 flex-1 flex-col bg-[var(--shell-canvas,#fef9fb)] [--aura-canvas:var(--shell-canvas,#fef9fb)]" inert={drawerOpen}>
            {frame ? <FrameTopBar basename={basename} remotes={remotes} unread={unreadCount} updates={updates} push={push} onVisit={remount} onToggleSidebar={() => setCollapsed(!collapsed)} /> : null}
            {/* The update notice heads the page, beside the sidebar and under the narrow-screen bar. */}
            <Update />
            <div className="remote-slot flex-1" key={visit} style={{ [OOPS_VAR]: `"${text('app.oops')}"` } as CSSProperties}>
              <Routes>
                <Route path="/dashboard/*" element={<Dashboard />} />
                <Route path="/tenders/*" element={<Tenders />} />
                <Route path="/drafting/*" element={<Drafting />} />
                <Route path="/workflows/*" element={<Workflows />} />
                <Route path="/admin/*" element={<Admin />} />
                <Route path="/billing/*" element={<Billing />} />
                <Route path="/me/*" element={<Account />} />
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </div>
            {/* The page's notices, stacked at the bottom so two never cover each other. Sticky, in the page's
                flow: they stay in view, and the page ends below them, so the remote's last controls scroll clear. */}
            <Notices banners={banners} readOnlyUntil={readOnlyUntil} basename={basename} billing={remotes.has(BILLING_REMOTE)} contextLoaded={Boolean(context)} onVisit={remount} onBannerAction={onBannerAction} />
          </div>
        </div>
      </BrowserRouter>
    </MFEErrorBoundary>
  )
}
