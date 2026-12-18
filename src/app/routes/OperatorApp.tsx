// The operator deployment's app: one remote, `operator` (mfe-operator), under /operator/*, in the same frame as
// the tenant deployment (AppSidebar beside the page, AppTopBar above it) with the console's links. No tenant
// routes, no workspace banners and no "context unavailable" notice: an operator has no session context by design
// (P-35 is a tenant call). The remote reads the user and sign-out from the SDK.
//
// While the frame is mounted, <html data-shell-frame="operator"> tells the remote that the shell draws the
// header and menu, so it draws only its page. Without the attribute (standalone, an older shell) it draws its own.
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { MFEErrorBoundary, RemoteBoundary, useCurrentUser, useRouteTemplate, useSignOut } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useShellText, type ShellKey } from '../../shared/i18n'
import { AppSidebar, type FrameLink } from '../../presentation/widgets/AppSidebar'
import { AppTopBar } from '../../presentation/widgets/AppTopBar'
import { AppError } from '../../presentation/widgets/AppError'
import { HEADER_HEIGHT_VAR, RouterBridge, SHELL_MFE, SIDEBAR_WIDTH_VAR, heightOf, usePublishedSize, widthBeside, type RouterNavigate } from './App'

export const OPERATOR_REMOTE = 'operator'

/** The attribute on <html> that tells mfe-operator the shell draws its frame. */
export const SHELL_FRAME_ATTR = 'data-shell-frame'

/** The console's sections: paths inside mfe-operator's own router. */
const BILLING_SECTIONS: readonly { id: string; to: string; label: ShellKey }[] = [
  { id: 'billing-operator.shortfalls', to: '/operator/billing/shortfalls', label: 'app.frame.operator.billing.shortfalls' },
  { id: 'billing-operator.reconciliation', to: '/operator/billing/reconciliation', label: 'app.frame.operator.billing.reconciliation' },
  { id: 'billing-operator.priceBook', to: '/operator/billing/price-book', label: 'app.frame.operator.billing.priceBook' },
  { id: 'billing-operator.certifications', to: '/operator/billing/certifications', label: 'app.frame.operator.billing.certifications' },
  { id: 'billing-operator.reports', to: '/operator/billing/reports', label: 'app.frame.operator.billing.reports' },
]
const OPERATOR_SECTIONS: readonly { id: string; to: string; label: ShellKey }[] = [
  { id: 'operator.tenants', to: '/operator/tenants', label: 'app.frame.operator.tenants' },
  { id: 'operator.ownerless', to: '/operator/ownerless', label: 'app.frame.operator.ownerless' },
  { id: 'operator.departments', to: '/operator/departments', label: 'app.frame.operator.departments' },
  { id: 'operator.plans', to: '/operator/plans', label: 'app.frame.operator.plans' },
]

/** The address bar's path and query: what the remote's own router shows. */
const addressBar = () => window.location.pathname + window.location.search

const within = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`)

function OperatorBilling() {
  useRouteTemplate('/operator/billing')
  const text = useShellText()
  return <RemoteBoundary remote="billing-operator" module="./App" fallback={<div className="p-6">{text('app.loadingBilling')}</div>} />
}

function Operator() {
  useRouteTemplate('/operator')
  const text = useShellText()
  return (
    <RemoteBoundary
      remote={OPERATOR_REMOTE}
      module="./App"
      fallback={<div className="flex h-full min-h-[60dvh] items-center justify-center font-sans text-[#52525b]">{text('app.loadingOperator')}</div>}
    />
  )
}

/** Sets html[data-shell-frame="operator"] while mounted. */
function useFrameSignal() {
  useLayoutEffect(() => {
    const root = document.documentElement
    root.setAttribute(SHELL_FRAME_ATTR, 'operator')
    return () => root.removeAttribute(SHELL_FRAME_ATTR)
  }, [])
}

function useOperatorFrame({ onVisit }: { onVisit: () => void }) {
  const text = useShellText()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const user = useCurrentUser()
  const signOut = useSignOut()
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const topBar = useRef<HTMLDivElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  usePublishedSize(topBar, HEADER_HEIGHT_VAR, heightOf)
  usePublishedSize(sidebar, SIDEBAR_WIDTH_VAR, widthBeside)
  useFrameSignal()
  // Each link is a page inside the one remote, whose router does not see this one's navigation: a move that
  // changes the address bar remounts the remote at the new URL; a click on the page the user is on changes
  // nothing and remounts nothing, so the remote's state (an unsaved form) is kept.
  const go = (to: string) => {
    const before = addressBar()
    void navigate(to)
    if (addressBar() !== before) onVisit()
  }
  // One main menu, "Operator", with the console's sections as its sub-menu (as Admin and Workflows are in the
  // tenant frame): the parent only opens and closes the list, and starts open while the user is in the console.
  // The console's index redirects to Tenants inside its own router, which this one does not see: the bare
  // `/operator` counts as the Tenants page.
  const sections: FrameLink[] = OPERATOR_SECTIONS.map((s) => ({
    id: s.id,
    to: s.to,
    href: s.to,
    label: text(s.label),
    current: within(pathname, s.to) || (s.id === 'operator.tenants' && pathname === '/operator'),
  }))
  const billingSections: FrameLink[] = BILLING_SECTIONS.map((s) => ({ id: s.id, to: s.to, href: s.to, label: text(s.label), current: within(pathname, s.to) }))
  const inBilling = within(pathname, '/operator/billing')
  const links: FrameLink[] = [
    { id: OPERATOR_REMOTE, to: '/operator', href: '/operator', label: text('app.frame.operator.menu'), current: within(pathname, '/operator') && !inBilling, children: sections },
    { id: 'billing-operator', to: '/operator/billing/shortfalls', href: '/operator/billing/shortfalls', label: text('app.frame.operator.billing'), current: inBilling, children: billingSections },
  ]
  return { links, collapsed, setCollapsed, drawerOpen, setDrawerOpen, topBar, sidebar, go, user, signOut, text }
}

function OperatorLayout({ onRouter }: { onRouter: ((navigate: RouterNavigate) => void) | undefined }) {
  const [visit, setVisit] = useState(0)
  const slot = useRef<HTMLDivElement>(null)
  const remount = useCallback(() => setVisit((v) => v + 1), [])
  const f = useOperatorFrame({ onVisit: remount })
  return (
    <div className="min-h-screen lg:flex!">
      {/* A remote's navigate() to another /operator page remounts it too (RouterBridge). */}
      {onRouter ? <RouterBridge onRouter={onRouter} onVisit={remount} /> : null}
      <AppSidebar
        topBarRef={f.topBar}
        sidebarRef={f.sidebar}
        collapsed={f.collapsed}
        onDrawerChange={f.setDrawerOpen}
        links={f.links}
        workspace={f.text('app.frame.operator')}
        onNavigate={f.go}
      />
      <div className="shell-page flex min-h-screen min-w-0 flex-1 flex-col bg-[var(--shell-canvas,#fef9fb)] [--aura-canvas:var(--shell-canvas,#fef9fb)]" inert={f.drawerOpen}>
        <AppTopBar user={f.user} onNavigate={f.go} onSignOut={() => void f.signOut()} onToggleSidebar={() => f.setCollapsed(!f.collapsed)} />
        <div ref={slot} className="remote-slot flex-1" key={visit}>
          <Routes>
            <Route path="/operator/billing/*" element={<OperatorBilling />} />
            <Route path="/operator/*" element={<Operator />} />
            <Route path="*" element={<Navigate to="/operator" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  )
}

export default function OperatorApp({ onRouter }: { onRouter?: (navigate: RouterNavigate) => void }) {
  return (
    <MFEErrorBoundary mfe={SHELL_MFE} fallback={(e) => <AppError reference={e.traceId ?? e.requestId} onRetry={e.retry} />}>
      <BrowserRouter>
        <OperatorLayout onRouter={onRouter} />
      </BrowserRouter>
    </MFEErrorBoundary>
  )
}
