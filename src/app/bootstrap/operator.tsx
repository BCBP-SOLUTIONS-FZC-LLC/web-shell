// The operator deployment's start-up (SDK alpha.11, `auth.operatorRealm`): the same page, a second path
// through the bootstrap. The page signs in to the platform operator realm only: no PUB-1, no workspace
// lookup, no P-35 (an operator has no session context), no `rememberWorkspace`, no `/t/<slug>/` URL, and
// none of the tenant refusal screens (wrong workspace, workspace unavailable). It never signs in without a
// click: first visit, sign-out and expiry each wait on a button. The SDK refuses any workspace but the
// operator one on this deployment, so a tenant session cannot start here.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  operatorWorkspace,
  signInAgain,
  type IdentityProvider,
  type SessionContext,
  type SessionState,
  type Workspace,
} from '@bcbp-solutions-fzc-llc/frontend-sdk/auth'
import type { RuntimeConfig } from '@bcbp-solutions-fzc-llc/frontend-sdk/config'
import { roleMapAuthorizer, setAuthorizer, setAuthzSubject } from '@bcbp-solutions-fzc-llc/frontend-sdk/authz'
import { initializeI18n } from '@bcbp-solutions-fzc-llc/frontend-sdk/i18n'
import { getLogger } from '@bcbp-solutions-fzc-llc/frontend-sdk/logging'
import { loadManifest, startVersionPolling } from '@bcbp-solutions-fzc-llc/frontend-sdk/mfe'
import { registerNavigator } from '@bcbp-solutions-fzc-llc/frontend-sdk/nav'
import { createStore } from '../../application/use-cases/loadSessionContext'
import { OPERATOR_ROLE, operatorPermissions } from '../../domain/rules/operatorPermissions'
import { workspaceResolver } from '../../infrastructure/api/iam'
import { shellNavigator } from '../../infrastructure/federation/navigator'
import { keepSharedTheme } from '../../infrastructure/storage/sharedTheme'
import { hideScreen } from '../layouts/screen'
import { showDeviceClock, showOperatorSignIn, showSessionEnded, showSignedOut } from '../layouts/sessionScreens'
import { ShellRoot } from '../providers/ShellRoot'
import OperatorApp from '../routes/OperatorApp'

export async function startOperator(o: {
  cfg: RuntimeConfig
  idp: IdentityProvider
  session: Extract<SessionState, { status: 'authenticated' | 'anonymous' }>
}): Promise<void> {
  const { cfg, idp, session } = o
  const operator = operatorWorkspace(cfg.auth) as Workspace
  // After a sign-out the SDK asks for credentials itself (prompt=login), so a live SSO session cannot sign
  // the previous operator straight back in.
  const signIn = () => idp.login({ workspace: operator })

  if (session.status === 'anonymous') {
    if (session.reason === 'signed-out') showSignedOut(signIn)
    else if (session.reason === 'device-clock') showDeviceClock(signIn)
    else showOperatorSignIn(signIn)
    return
  }

  keepSharedTheme()
  // The realm is the signal: AuthZ Enrichment gives the platform realm's issuer `platform_operator` on
  // /api/v1/operator/* only. The subject is a UI hint (which screens show); every request is authorised again.
  setAuthorizer(roleMapAuthorizer(operatorPermissions))
  setAuthzSubject({ roles: [OPERATOR_ROLE] })

  let app: ReturnType<typeof createRoot> | undefined
  idp.subscribe((s) => {
    if (s.status === 'expired') {
      showSessionEnded(s, () =>
        signInAgain({
          idp,
          state: s,
          resolver: workspaceResolver,
          cfg: cfg.auth,
          // chooseWorkspace gives the operator workspace on this deployment: nothing is ever asked.
          ask: () => Promise.reject(new Error('an operator deployment never asks for a workspace')),
        }),
      )
    }
    if (s.status === 'anonymous' && s.reason === 'signed-out') {
      app?.unmount()
      app = undefined
      setAuthzSubject(undefined)
      showSignedOut(signIn)
    }
  })

  await initializeI18n({ defaultLocale: cfg.i18n.defaultLocale, supported: cfg.i18n.supportedLocales, detect: () => undefined })
  await loadManifest().catch((error: unknown) => getLogger().error('manifest load failed', { error }))
  startVersionPolling()

  // No session context for an operator, by design: the store stays empty and nothing asks P-35.
  const context = createStore<SessionContext | undefined>(undefined)
  const shell = {
    user: session.user,
    workspace: session.workspace,
    switchWorkspace: () => Promise.reject(new Error('switchWorkspace: an operator deployment has no tenant workspaces')),
    signOut: (opts?: { global?: boolean }) => idp.logout(opts),
  }
  hideScreen()
  app = createRoot(document.getElementById('app')!)
  app.render(
    <StrictMode>
      <ShellRoot context={context} shell={shell}>
        <OperatorApp onRouter={(navigate) => registerNavigator(shellNavigator(navigate, undefined))} />
      </ShellRoot>
    </StrictMode>,
  )
}
