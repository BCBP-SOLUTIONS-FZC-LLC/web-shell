// The operator deployment's app: one remote, `operator` (mfe-operator), under /operator/*. No sidebar, no
// tenant routes, no workspace banners and no "context unavailable" notice: an operator has no session
// context by design (P-35 is a tenant call). The remote reads the user and sign-out from the SDK.
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { MFEErrorBoundary, RemoteBoundary, useRouteTemplate } from '@bcbp-solutions-fzc-llc/frontend-sdk/react'
import { useShellText } from '../../shared/i18n'
import { AppError } from '../../presentation/widgets/AppError'
import { RouterBridge, SHELL_MFE, type RouterNavigate } from './App'

export const OPERATOR_REMOTE = 'operator'

function Operator() {
  useRouteTemplate('/operator')
  const text = useShellText()
  return (
    <RemoteBoundary
      remote={OPERATOR_REMOTE}
      module="./App"
      fallback={<div className="flex h-full min-h-[60dvh] items-center justify-center bg-[#030d1b] font-sans text-white/80">{text('app.loadingOperator')}</div>}
    />
  )
}

export default function OperatorApp({ onRouter }: { onRouter?: (navigate: RouterNavigate) => void }) {
  return (
    <MFEErrorBoundary mfe={SHELL_MFE} fallback={(e) => <AppError reference={e.traceId ?? e.requestId} onRetry={e.retry} />}>
      <BrowserRouter>
        {onRouter ? <RouterBridge onRouter={onRouter} onVisit={() => {}} /> : null}
        <div className="remote-slot min-h-screen">
          <Routes>
            <Route path="/operator/*" element={<Operator />} />
            <Route path="*" element={<Navigate to="/operator" replace />} />
          </Routes>
        </div>
      </BrowserRouter>
    </MFEErrorBoundary>
  )
}
