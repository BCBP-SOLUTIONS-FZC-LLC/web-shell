# Architecture reference

Condensed from [ARCHITECTURE.md](../ARCHITECTURE.md) and the [LLD](../docs/lld/web-shell-lld.md) (§3, §10, §12). Those win on conflict.

## Repository layout

`src/` follows the Frontend Architecture Constitution's structure: `app/` (composition root), `presentation/`, `application/`, `domain/`, `infrastructure/`, `shared/`. Tests stay in `test/` (ADR 0008).

| Path | What it is |
|---|---|
| `src/app/bootstrap/index.ts` | Rsbuild's entry: `import('./bootstrap')` (Module Federation async boundary); `showUnavailable` replaces `#app` on a throw, with words read from `shared/i18n/en.json` |
| `src/app/bootstrap/operator.tsx`, `src/app/routes/OperatorApp.tsx` | The operator deployment (`auth.operatorRealm`): `startOperator` after `idp.init()`, `/operator/*` in the shell frame, `html[data-shell-frame="operator"]`. See `docs/operator-deployment.md` |
| `src/app/bootstrap/bootstrap.tsx` | Composition root: SDK start-up order, session branches, `idp.subscribe`, the sign-in use cases built from infrastructure, render inside `ShellRoot`, the awaited P-35 check of a trial with a slug, P-35 background retry, the shell value's `refreshContext` for a remote's `useRefreshSessionContext` (SDK alpha.10; the same load, one at a time), the focus refresh (P-35 asked again on focus at most once a minute, `CONTEXT_REFRESH_MS`; a changed context applied, a refusal or another workspace's context replacing the app), start-up failure report (`the app could not start`), `registerNavigator`; the background P-1/P-27 load into the notices store, A5 (`showUpgradeWelcome`, never after expiry or over another screen) |
| `src/app/providers/ShellRoot.tsx` | `PlatformProvider` with the live context (store) and locale (`useLocale`) |
| `src/app/routes/App.tsx`, `routes/bannerActions.ts` | `Notices` (banners and the read-only notice with their links into Plan & Billing, from `bannerActions.ts`); `BrowserRouter` (basename `/t/<slug>` when the URL has one); `/dashboard/*` → `RemoteBoundary remote="dashboard" module="./App"`; `/tenders/*` → `RemoteBoundary remote="tenders" module="./App"` (mfe-tender); `/drafting/*` → `drafting` (mfe-drafting); `/workflows/*` → `workflows` (mfe-workflow-designer); `/billing/*` → `billing` (mfe-billing); `/admin/*` → `admin` (mfe-admin); `/me/*` → `me` (mfe-me); `*` → `/dashboard`; `Frame` (beside the routes unless flag `shell.frame` is `false`; the page is a `lg:flex` row, `inert` while the narrow-screen drawer is open; the `sidebar` prop saves the collapsed state): `AppSidebar` with the links to the `remotes` prop's served remotes, Admin on `useHasPermission('manage', 'members')` (`ADMIN_ENTRY`), the workspace switcher and user block wired to `useCurrentUser`, `useWorkspace`, `useSignOut`, `useSwitchWorkspace`; links follow the shell's router, a link to the current section remounts the routes (`key={visit}`); `--shell-sidebar-width` (the sidebar beside the page, `0px` as a drawer) and `--shell-header-height` (the narrow-screen bar, `0px` on a wide screen), published by `usePublishedSize`; `onRouter` hands the bootstrap a navigate (`RouterBridge`) that remounts the section the shell's routes show when a move inside it changes the path or query; mounts the update, workspace-banner, read-only and missing-permissions widgets (the last three in one bottom stack, `NoticeStack`: `sticky bottom-0` after the routes in a `min-h-screen` flex column, never fixed over the remote; it publishes its height as `--shell-notices-height` on `<html>`, `NOTICES_HEIGHT_VAR`); `notices` prop (the bootstrap's store, read with `useSyncExternalStore`); the SDK's `MFEErrorBoundary` (`mfe="web-shell"`) around the router shows `AppError` on a render error |
| `src/app/layouts/screen.tsx` | `#shell-screen` fixed overlay host: `showScreen`, `hideScreen`, `isScreenShown` (the bootstrap skips A5 while another screen is up), `resetScreen` |
| `src/app/layouts/sessionScreens.tsx` | Mounts the session screens: `askForWorkspace`, `showSignedOut`, `showDeviceClock`, `showSessionEnded`, `showWrongWorkspace`, `showWorkspaceUnavailable` (A6/A8), `showWorkspaceLoading` (words only while P-35 is awaited before anything renders), `showWorkspaceLoadFailed` (a trial whose P-35 never loaded), `showUpgradeWelcome` (A5), `showWorkspaceNotFound` (re-exports `WORKSPACE_NOT_FOUND`) |
| `src/presentation/pages/login/` | `LoginPage`, `useEmailSignIn` (submit, forgot password; the remembered-email repository is a prop) |
| `src/presentation/features/session-screens/SessionScreens.tsx` | The screens as components: `SignInScreen` (calls the use cases it is given; every failure → catalogue words), `SignedOutDialog`, `DeviceClockDialog`, `SessionEndedDialog`, `WrongWorkspaceDialog`, `WorkspaceNotFoundDialog`, `UpgradeWelcomeDialog` (A5), `WorkspaceUnavailableDialog` (A6/A8, one per `WorkspaceBlock`), `WorkspaceLoadingScreen` ("Loading your workspace…", `role="status"`), `WorkspaceLoadFailedDialog` (a trial whose P-35 never loaded: Try again, Sign out, Switch workspace), `WORKSPACE_NOT_FOUND` |
| `src/presentation/components/` | `BrandLogo`, `Icons` (the sidebar's inline SVG line icons, decorative), `PageLinks` (help/legal links shown only with a URL, Forgot password button) |
| `src/presentation/widgets/` | `AppSidebar` (dark: an icon rail beside a panel of labels, collapsible to the rail on a wide screen; the workspace with Switch workspace, section links with icons, Admin in its own group, My account, the user, Sign out; a drawer opened from a bar on a narrow screen; all as props; icons from `components/Icons.tsx`), `UpdateAvailable`, `ContextUnavailable` (state and reload passed in as props), `ReadOnlyNotice` (`App` mounts it while `useReadOnly()` is true; `until`: P-1's grace date), `WorkspaceBanners` (banners as props, from the bootstrap's store), `AppError` (the shell's error page: catalogue words, reference, Try again) |
| `src/application/` | `signIn.ts` (`SignInUseCases`), `use-cases/resolveWorkspace.ts`, `use-cases/requestPasswordReset.ts` (ports injected), `use-cases/refreshTokenQuota.ts` (UM-T1 on start and on focus, at most every 5 minutes), `use-cases/loadWorkspaceStatus.ts` (P-1, and P-27 when asked; failures reported and skipped), `use-cases/loadSessionContext.ts` (`blockedWorkspace`: P-35 refusal → `WorkspaceBlock`, re-exports the type; `settleRefusal`: one re-ask of a membership refusal after 5 s; `refusalIsReasked`: whether it re-asks; `isTransient`, `retrySessionContext` 1 s, 2 s, 4 s, abortable, `retryable` option (default `isTransient`); `createStore`) |
| `src/domain/` | `repositories/tokenQuota.ts` (`TokenQuotaSource`), `repositories/shellMetrics.ts` (`ShellMetrics`, the contract behind the shell's Tier 3 metrics; the closed label sets are `RefusalReason` in `rules/workspaceAccess.ts` and `BannerName`, `ActionName` in `rules/workspaceBanners.ts`), `repositories/rememberedEmail.ts` (contract), `errors.ts` (`WorkspaceNotFoundError`), `rules/permissions.ts` (`IAM_ROLES`, `permissions`: role → `action:resource`; `ADMIN_PERMISSIONS`, `ADMIN_ENTRY`: the sidebar's Admin check), `rules/identifier.ts` (what the sign-in box accepts and may remember), `rules/workspaceAccess.ts` (`workspaceBlock`: P-35 status and `errorCode` → `WorkspaceBlock`), `rules/workspaceBanners.ts` (`workspaceBanners`, `readOnlyUntil`, `recentlyUpgraded`), `repositories/workspaceStatus.ts` (`WorkspaceStatusSource`, `UpgradeWelcomeRepository`), `repositories/sidebarPreference.ts` (`SidebarPreferenceRepository`) |
| `src/infrastructure/api/iam.ts` | `toWorkspace` (PUB-1), `toSessionContext` (P-35), `toTenantStatus` (P-1), `toSeatUsage` (P-27), `workspaceResolver`, `sessionContextSource`, `loadSessionContextOnce`, `workspaceStatusSource` over a lazy `createApiClient()` |
| `src/infrastructure/auth/passwordReset.ts` | `passwordResetUrl(workspace)`: Keycloak `login-actions/reset-credentials` from `getConfig().auth` |
| `src/infrastructure/storage/rememberedEmail.ts` | `localStorageRememberedEmail` (the one raw-storage file) |
| `src/infrastructure/storage/sharedTheme.ts` | `keepSharedTheme`: puts the saved theme mode (`html[data-theme]`, `html[data-palette]`) on the page before a remote mounts and saves later changes, in the SDK's `storage('shell')` (`theme`, `palette`), per workspace |
| `src/infrastructure/storage/sidebarPreference.ts` | `sidebarPreferenceStorage`: whether the sidebar is collapsed, in the SDK's `storage('shell')` (`sidebarCollapsed`), per workspace; implements `SidebarPreferenceRepository` |
| `src/infrastructure/telemetry/metrics.ts` | `createShellMetrics`: the four Tier 3 `portal_web_shell_*` metrics over the SDK's `getServiceMeter`; implements `ShellMetrics` (ADR 0009) |
| `src/infrastructure/api/usage.ts` | `tokenQuotaSource`: Usage & Metering UM-T1 (`GET /api/v1/tenants/:id/usage`) for the quota banner; implements `TokenQuotaSource` |
| `src/infrastructure/api/notifications.ts`, `api/pushDevices.ts` | `unreadCountSource` (the bell's count) and the push-device API (`POST` / `DELETE /api/v1/push-devices`) |
| `src/infrastructure/stream/llmEvents.ts` | `llmEventSource`: the Workflow Stream Gateway's ticketed stream (`POST /api/v1/stream/tickets`, `GET /api/v1/stream`, the SDK's `openEventStream`) for the five `llm.<Type>` frames; implements `LlmEventSource` |
| `src/infrastructure/push/webPush.ts` | `webPushBrowser`: permission, the service worker `/sw.js` (registered through a Trusted Types policy named `platform-sdk` that admits only that URL), the push subscription |
| `src/infrastructure/storage/pushDevice.ts` | `pushDeviceStorage`: the device id and its owner (`sub`) in the SDK's `storage('shell')`; a device saved for another user is dropped at start-up |
| `src/infrastructure/storage/upgradeWelcome.ts` | `upgradeWelcomeStorage`: the A5 seen flag in the SDK's `storage('shell')` |
| `src/infrastructure/federation/navigator.ts` | `shellNavigator(navigate, basename)`: under the basename → router, else a full load; the path decides (`appId` ignored). The `navigate` it gets (`RouterBridge` in `App.tsx`) remounts the section the shell's routes show when the target is inside it and the path or query changed |
| `src/infrastructure/i18n/shellMessages.ts` | `registerShellMessages`: registers the `shell` namespace and loads it before any screen (bootstrap only) |
| `src/shared/i18n/` | `en.json` (every user-facing word, keyed), `catalogues.ts` (tag → language → English), `index.ts`: `useShellText` (React), `shellText`, `shellDate` (a date in the current locale), `ShellKey` |
| `src/shared/constants/links.ts` | Help and legal links (labels are keys; URLs unset until official) |
| `src/shared/ui/` | `assets/images/` (carousel photos, the logo and the wide logo, content-hashed under `/assets/`), `theme/`, `index.css` |
| `src/shared/types/globals.d.ts` | `__ENVIRONMENT__`, `__BUILD_VERSION__` |
| `rsbuild.config.ts` | `pluginReact`, `pluginPlatform({ role: 'shell' })`, `pluginVersionJson`; output, CSS, dev server |
| `config/` | Dev only: `runtime.local.json`, `remotes.local.json`, `dev-platform.mjs` (+ `.d.mts`) |
| `public/` | `config/runtime.json` (prod defaults), `remotes/manifest.json` (`{}`), favicons |
| `nginx/default.conf`, `Dockerfile` | The image |
| `nginx/security.d/*.conf.example` | CSP and HSTS to mount at `/etc/nginx/security.d/` where no CloudFront fronts the image (until next month: every environment) |
| `keycloak/`, `scripts/`, `docker-compose.keycloak.yml` | Local realm `tenant-bcbp`, theme, compose and seed helpers |
| `test/` | `unit/`, `integration/`, `e2e/`, `fixtures/`, `smoke/`, `browser/` (Playwright: `shell.spec.ts`, `billing.spec.ts` (the real mfe-billing, `BILLING_DIST`), `dashboard.spec.ts`, `operator.spec.ts`, `server.ts`), `setup.ts` |
| `playwright.config.ts` | The browser suite: three engines, one worker, HTTPS servers from `test/browser/global-setup.ts` |
| `docs/` | `lld/`, `architecture/mermaid/*.mmd`, `pipeline/`, runbooks (coverage gate, image scan, release, start-up failure), `hosting-without-cloudfront.md` |
| `.github/scripts/` | CI and release scripts: coverage gate, bundle budget, smoke, release asset (source maps → artifact), release notes, provenance (`imagetools`) |

## Module rules

| Layer | May import | Never |
|---|---|---|
| `domain/` | SDK types only | React, the browser, any other layer |
| `application/` | `domain/`; SDK types and `/problem` error classes | React, the browser, `infrastructure/`, `presentation/`, `app/` (ports are injected) |
| `infrastructure/` | `domain/`, `shared/i18n`, the SDK | `presentation/`, `application/`, `app/` |
| `presentation/` (any folder) | pages: components, `domain/`, `application/` types, `shared/`; features: pages, components, `domain/`, `application/` types, `shared/i18n`; components: `shared/` only; widgets: `shared/i18n`, components | `infrastructure/`, `app/`, the SDK, `application/` values; `fetch`, storage, `location`, `history`, `navigator`, `open` |
| `presentation/features/` (session screens) | as above, plus SDK `/auth` types | SDK `/auth` values (no login without a click) |
| `shared/` | `i18n`: SDK `/i18n`, `/react` (text, dates); `constants`: `i18n`; `ui`, `types`: nothing | any shell layer |
| `app/` | `bootstrap.tsx`: every layer except presentation and `shared/constants`, which it reaches through `layouts`, `providers` and `routes` (the only importer of `infrastructure/`, the only module that renders `#app`); `routes`, `providers`, `layouts`: only what they render or provide (arch-lint) | — |

Enforced twice: `eslint.config.js` (editor feedback, browser globals; `test/unit/layer-rules.test.ts`) and `.dependency-cruiser.cjs` (`npm run arch-lint`: every dependency declared per component; `test/unit/arch-lint.test.ts`). Fix a violation by injecting a port or passing a prop from `app/`, never by widening a rule.

SDK subpaths in use: `/core /config /tracing /logging /metrics /flags /auth /http /authz /i18n /mfe /nav /problem /security /storage /react`. Tests also use `/testing` and `contracts/*.json`.

## Build

The preset owns: container `shell`, `var` library, strict singletons (`react`, `react-dom`, `@opentelemetry/api`, every SDK subpath), JS output paths, chunk integrity (sha384, also on the `index.html` entry), `crossOriginLoading: 'anonymous'`, hidden source maps. The shell sets only: entry `index`, `source.define` (`__ENVIRONMENT__`, `__BUILD_VERSION__`), non-JS `distPath` → `assets`, `inlineScripts/inlineStyles: false`, `cssLoader.url.filter` (root-relative `url()`s left as written, relative ones bundled), dev port 5001 with `hmr: false`. The preset's `SdkVersionPlugin` fails a build whose installed SDK is not the preset's version. Never set Rsbuild's own `moduleFederation` (the plugin refuses it).

## Hosting (nginx)

| Location | Cache | Missing |
|---|---|---|
| every response | gzip; `nosniff`, Referrer-Policy, `X-Frame-Options: DENY`, COOP, CORP, Permissions-Policy (`add_header_inherit merge`); `server_tokens off` | — |
| `/\.` (dotfiles) | — | 404 |
| `/healthz` | — | constant `ok` |
| `/config/runtime.json`, `/remotes/manifest.json`, `/version.json`, `/index.html` | `no-cache` | 404 |
| `/assets/` | `immutable`, 1 year | 404 |
| `/(api\|otel\|csp-report\|config\|remotes\|assets)/…` | — | 404 |
| any path with an extension | `no-cache` | 404 |
| `/` (extension-less) | `no-cache` | `index.html` |

No CSP or HSTS in the image. CloudFront sends the platform's; until it exists (next month), each environment mounts `nginx/security.d/csp.conf` and `hsts.conf` (`include /etc/nginx/security.d/*.conf`). Never both: two CSPs are both enforced. See `docs/hosting-without-cloudfront.md`.

## Tests

| Layer | Notes |
|---|---|
| `test/unit` | `iam.test.ts` uses `createTestPlatform` + `mockApi` and the SDK's `contracts/*-cases.json`; `dev-platform.test.ts` is `@vitest-environment node` with real HTTP |
| `test/integration` | `bootstrap.test.tsx` replaces every SDK subpath with recording fakes (`vi.mock`) and asserts the order |
| `test/e2e/shell.test.tsx` | Real bootstrap and SDK. `load(path)` = unmount roots, clear `globalThis[Symbol.for('@bcbp-solutions-fzc-llc/frontend-sdk')]`, `vi.resetModules()`, remove the page's `window` `focus` listeners (the focus refresh's; recorded by a wrapper, as a page load drops them), import the bootstrap again. Needs `server.deps.inline` for the SDK in `vitest.config.ts`. Stubs: the remote's entry `<script>` (defines `window.__platform_mfe_dashboard`, or `__platform_mfe_tenders`, `__platform_mfe_drafting`, `__platform_mfe_workflows`, `__platform_mfe_admin`, `__platform_mfe_me` for their `/remotes/<name>/…` entries), `location.assign/replace` (recorded), `HTMLFormElement#submit` (the sign-out POST, recorded), `createRoot` (tracked) |
| `test/fixtures` | `FakeKeycloak` (`approve()`, token endpoint, PKCE check, refresh rotation, `now` for clock skew, OIDC discovery per realm: `discoveries`, and `deleted` realms fail like Keycloak's 404 without CORS), `FakeNetwork` (`on('GET /path', …)`, `sent(path)`), `FakeBroadcastChannel` |
| `test/smoke` | `vitest.smoke.config.ts`; `SMOKE_BASE_URL` required; `SMOKE_MODE` `image` (localhost default) or `live` (CSP incl. `form-action`, HSTS, nosniff, P-35 and R&G's `/api/v1/answers` routed: 401 without a token, never 404; `SMOKE_OPERATOR=1` for the operator deployment) |
| `test/browser/shell.spec.ts` | Production build in Chromium, Firefox, WebKit over HTTPS with the production CSP; fake Keycloak on a second origin; a stub remote on the shared SDK. 12 cases × 3 engines. Not in `npm test` |
| `test/browser/operator.spec.ts` | The operator deployment on a third origin (`auth.operatorRealm`, both realms on the fake Keycloak). 5 cases × 3 engines. Not in `npm test` |
| `test/browser/dashboard.spec.ts` | Same, with a real mfe-dashboard build (`REMOTE_DIST`). 4 cases × 3 engines; CI `Dashboard contract` (informational) |
