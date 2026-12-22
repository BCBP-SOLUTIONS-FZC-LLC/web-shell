# web-shell against the Frontend Architecture Constitution 1.0

First written for `main` at `6901bdc` (SDK `1.0.0-alpha.6`, 2026-11-06), re-checked on 2026-12-21 against `main` at `35ef608` (`v0.8.1`, SDK `1.0.0-alpha.12`) and the changes of that day (the banners' actions, the quota banner, the shell's metrics), with the outputs the constitution requires for an existing microfrontend: assessment, violations, target architecture, folder plan, dependency cleanup, migration roadmap and ADRs ([`docs/adr/`](../adr/)). Every finding below is checkable in the repository.

## Status (2026-12-21)

Roadmap steps 1–5 are merged (PRs #45–#50), plus an architecture lint (#49) and an error boundary around the shell's own screens (#51). **V1–V4 and V6 are fixed; V5, V7 and V8 are open.** V5 waits on every deployed `runtime.json` naming its `environment` (LLD §15). V6 (the shell's metrics were first placed in `app/bootstrap/`, not `infrastructure/telemetry/`) was found and fixed in the change that added them. V7 is new: the constitution requires API schema validation, and only PUB-1, P-35 and now UM-T1 have it (§2). The rules are enforced by `eslint.config.js` and `npm run arch-lint` (`.dependency-cruiser.cjs`). The 2026-12-21 re-check found no layer violation: nothing in `presentation/` reaches `fetch`, storage or Keycloak; `application/` and `domain/` import no React and no browser API. Sections 1–2 record the assessment as it was at `6901bdc`; the status column says what changed.

## 1. Assessment

web-shell is the **shell**, not a domain microfrontend. Per the constitution's Module Federation section it owns navigation, layout, authentication bootstrap, runtime configuration, shared providers and MFE registration; it owns no business domain. Most of what it owns is implemented by the platform SDK (`@bcbp-solutions-fzc-llc/frontend-sdk`), which the shell configures and wires.

| Constitution area | Status | Evidence |
|---|---|---|
| Domain ownership | ✅ | No business logic of any domain (tenders, contracts…); the dashboard is the remote `dashboard` |
| Required project structure | ✅ (was ❌) | `src/{app,presentation,application,domain,infrastructure,shared}` since #50; was `src/{pages,platform,components}` (V1). A subfolder the constitution lists is created when something belongs in it: there is no `domain/entities`, `value-objects` or `events` (ADR 0001: the shell owns no business domain), no `application/commands`, `queries` or `services` (the use cases are in `use-cases/`), no `shared/hooks` or `utilities`; `infrastructure/telemetry/` exists since the shell's metrics (V6) |
| Dependency rules (presentation → application → domain; infrastructure implements contracts) | ✅ (was ❌) | Use cases and repository contracts (#46; today eight in `domain/repositories/`: remembered email, workspace status, sidebar, notifications, push devices, token quota, shell metrics, LLM events), enforced by ESLint (#47) and arch-lint (#49, 99 modules); presentation used to reach storage and infrastructure (V2, V3) |
| State management | ⚠️ ADR 0002 | No server-state lists or client stores; shared cross-MFE state is the shell's (SDK `PlatformProvider`), as required |
| API access through repositories | ✅ | Only `infrastructure/api/` calls APIs, through the SDK `ApiClient`: `iam.ts` (PUB-1, P-35, P-1, P-27; implements the SDK ports `WorkspaceResolver`, `SessionContextSource` and the domain's `WorkspaceStatusSource`), `notifications.ts` (`UnreadCountSource`), `pushDevices.ts` (`PushDeviceApi`), `usage.ts` (`TokenQuotaSource`, Usage & Metering UM-T1) |
| Runtime configuration | ✅ / ⚠️ | `/config/runtime.json` for every environment value, including `environment` (alpha.6); the build-time fallback remains until each deployed file names it (V5) |
| Module Federation, remote loading | ✅ | Entries from `/remotes/manifest.json` with integrity; no hard-coded remote URL |
| Authentication centralised | ✅ | One OIDC provider (SDK) in the shell; remotes use `useCurrentUser`, `useSignOut` |
| Shared libraries | ✅ | Only platform SDK, preset and lint plugin are shared; no domain code shared |
| Design system | ⚠️ ADR 0006 | No `platform-design-system` exists yet; shell-local Tailwind + daisyUI components |
| Observability | ✅ ADR 0003 | OpenTelemetry tracing, logging, metrics, correlation ids, error boundaries (`RemoteBoundary` for the remote; `MFEErrorBoundary` around the shell's own routes since #51) from the SDK; the SDK's `PlatformProvider` is the `TelemetryProvider`. The shell's own metrics are Tier 3 `portal_web_shell_*` (four: refusals, banner actions, push operations, ready time; failed API calls are the SDK's Tier 1 `platform_web_http_client_failures_total{route}`, not counted twice), behind the domain's `ShellMetrics` and implemented in `infrastructure/telemetry/` (V6, ADR 0009); recorded in the page, not exported under v1's essential-only consent ([observability.md](../observability.md)) |
| Accessibility (WCAG 2.1 AA) | ✅ | axe-core (happy-dom) on every screen; axe colour contrast in Chromium, Firefox, WebKit |
| Security | ✅ | Production CSP with Trusted Types enforced by the browser suite; no secrets; tokens in memory only |
| Internationalisation | ✅ (was ❌) | Every user-facing word is a key of the SDK `/i18n` `shell` namespace since #48 (201 keys on 2026-12-22), guarded by a syntax-tree test. Was: about 30 hard-coded user-facing strings; the SDK's `/i18n` (the platform localisation framework) is initialised but not used for the shell's text (V4) |
| Testing | ✅ / ⚠️ V7 | Vitest unit, integration and e2e (709 tests; coverage gate 95%, 98.0% of lines today). **Domain 100% of lines and branches** (target > 90%); application 100%, app 99.7%, presentation 99.7%, infrastructure 86% (browser adapters, covered by the real-browser suite). React Testing Library; Playwright in Chromium, Firefox and WebKit; contract runs against the real dashboard, `mfe-me`, `mfe-operator` and `mfe-billing` builds (`npm run test-contract`). **API schema validation** (required): PUB-1 and P-35 against the SDK's contract cases from IAM's Swagger, UM-T1 against a pinned copy of Usage & Metering's Swagger (`test/unit/usage-contract.test.ts`); P-1, P-27, notification-api (unread count, push devices) have none (V7) |
| Deployment: S3 + CloudFront, build once | ⚠️ ADR 0007 | Interim nginx image until CloudFront (next month); the release tarball is the S3 artefact; one build per environment is now possible (V5) |

## 2. Violations

| # | Rule | Where | Change | Status |
|---|---|---|---|---|
| V1 | Required project structure | `src/pages`, `src/platform`, `src/components` | Move to `app/`, `presentation/`, `application/`, `domain/`, `infrastructure/`, `shared/` (§4) | Fixed (#50) |
| V2 | Presentation → LocalStorage forbidden | `src/pages/useEmailSignIn.ts` → `src/pages/rememberEmail.ts` (`localStorage`) | `RememberedEmailRepository` contract in `domain/`, `LocalStorageRememberedEmail` in `infrastructure/storage/`, used through a use case | Fixed (#46) |
| V3 | Presentation → infrastructure / browser navigation | `src/platform/SessionScreens.tsx` calls `workspaceResolver.resolve` (PUB-1), `passwordResetUrl`, `window.location.assign` | Use cases `ResolveWorkspace`, `RequestPasswordReset` in `application/use-cases/`; screens call them | Fixed (#46) |
| V4 | All user-facing text localised | `LoginPage.tsx`, `SessionScreens.tsx`, `App.tsx`, `PageLinks.tsx`, `links.ts`, `useEmailSignIn.ts`, `index.ts` | Shell namespace in the SDK's `/i18n` (`registerNamespace('shell', …)`, `useT('shell')` / `t('shell', …)`), English catalogue `shared/i18n/en.json` | Fixed (#48) |
| V5 | Build once, deploy everywhere | `__ENVIRONMENT__` / `PLATFORM_ENVIRONMENT` fallback in `bootstrap.tsx` | Remove once every deployed `runtime.json` names `environment` (LLD §15) | Open: waits on operators (LLD §15) |
| V6 | Observability: telemetry belongs in `infrastructure/telemetry/` behind a domain contract | The shell's first metrics, written in `app/bootstrap/metrics.ts` (2026-12-21) | Contract `ShellMetrics` in `domain/repositories/shellMetrics.ts`, implementation in `infrastructure/telemetry/metrics.ts`, the closed label sets in the domain (`RefusalReason`, `BannerName`, `ActionName`); the bootstrap wires it (ADR 0009) | Fixed (same change) |
| V7 | Contract tests: API schema validation | P-1, P-27 (IAM), notification-api (`unread-count`, `push-devices`) are called with only hand-written test bodies; UM-T1 now has a pinned Swagger and a test that generates its body from the schema | Pin each service's Swagger in `test/fixtures/contracts/` and add the same test as `usage-contract.test.ts` when the service publishes one (IAM's P-1 and P-27 are in the SDK's contract cases only for PUB-1 and P-35; notification-api has no Swagger in this repository's reach) | Open for P-1, P-27, notification-api; UM-T1 done |
| V8 | Performance review: the entry chunk carries the whole English catalogue | `app/bootstrap/index.ts` (the static unavailable page, which may import nothing shared) imports `en.json` for two strings, and the bundler keeps all of it in the entry chunk: 165 keys on `main`, 201 with Plan & Billing, the AI updates and the Drafting menu, so the entry went from 11.4 to 12.3 KB gzip | Short term: the entry budget goes from 12 to 13 KB on purpose (this PR). Target: the unavailable page reads its two strings from a file of its own (an `unavailable` catalogue the English one is generated or checked against), so the entry stops growing with every key | Open |

Not violations, recorded as decisions: state libraries (ADR 0002), telemetry provider (0003), runtime config schema (0004), localisation framework (0005), design system (0006), hosting (0007), the shell's thin domain (0001), tests at the repository root (0008), the shell's metrics behind a domain contract (0009).

## 3. Target architecture

```mermaid
flowchart TB
  subgraph app["app/ (composition root)"]
    bootstrap["bootstrap/ index.ts, bootstrap.tsx<br/>SDK start-up order"]
    providers["providers/ ShellRoot<br/>(PlatformProvider: auth, user, tenant, telemetry)"]
    routes["routes/ App<br/>/t/&lt;slug&gt;/dashboard → RemoteBoundary"]
  end
  subgraph presentation["presentation/"]
    pages["pages/ LoginPage"]
    features["features/ session-screens, banners"]
    components["components/ BrandLogo, PageLinks, Dialog"]
  end
  subgraph application["application/ (no React)"]
    usecases["use-cases/ ResolveWorkspace, RequestPasswordReset,<br/>RememberEmail, LoadSessionContext (retry)"]
  end
  subgraph domain["domain/ (no React, no browser)"]
    rules["rules/ permissions (role map)"]
    contracts["repositories/ RememberedEmailRepository<br/>(+ SDK ports WorkspaceResolver, SessionContextSource)"]
  end
  subgraph infrastructure["infrastructure/"]
    api["api/ iam (PUB-1, P-35, P-1, P-27), notifications, pushDevices, usage"]
    auth["auth/ password reset URL"]
    storage["storage/ remembered email (localStorage)"]
    federation["federation/ navigator (SDK registerNavigator)"]
    telemetry["telemetry/ metrics (portal_web_shell_*)"]
  end
  sdk[["@bcbp-solutions-fzc-llc/frontend-sdk"]]
  presentation --> application --> domain
  infrastructure --> domain
  app --> presentation & application & infrastructure
  infrastructure --> sdk
  app --> sdk
```

`app/` is the composition root: the only place that wires infrastructure into use cases and renders. The SDK sits under infrastructure and app; presentation never imports it except the React hooks of `/react` (as remotes do).

## 4. Folder restructuring plan

| Today | Target |
|---|---|
| `src/index.ts`, `src/bootstrap.tsx` | `src/app/bootstrap/index.ts`, `bootstrap.tsx` (`rsbuild.config.ts` entry follows) |
| `src/App.tsx` | `src/app/routes/App.tsx` |
| `src/platform/ShellRoot.tsx` | `src/app/providers/ShellRoot.tsx` |
| `src/platform/screen.tsx` | `src/app/layouts/screen.tsx` (the overlay host) |
| `src/pages/LoginPage.tsx`, `useEmailSignIn.ts` | `src/presentation/pages/login/` |
| `src/platform/SessionScreens.tsx` | `src/presentation/features/session-screens/` (UI only), mounted by `src/app/layouts/sessionScreens.tsx` |
| `src/components/BrandLogo.tsx`, `src/pages/PageLinks.tsx` | `src/presentation/components/` |
| `App.tsx` `UpdateAvailable`, `ContextUnavailable` | `src/presentation/widgets/` |
| — (logic inside `SessionScreens`, `useEmailSignIn`) | `src/application/use-cases/` |
| `src/platform/sessionContext.ts` | `src/application/use-cases/loadSessionContext.ts` (retry, store) |
| `src/platform/permissions.ts` | `src/domain/rules/permissions.ts` |
| — | `src/domain/repositories/rememberedEmail.ts` (contract) |
| `src/platform/iam.ts` | `src/infrastructure/api/iam.ts` |
| `src/platform/passwordReset.ts` | `src/infrastructure/auth/passwordReset.ts` |
| `src/pages/rememberEmail.ts` | `src/infrastructure/storage/rememberedEmail.ts` (the one `no-raw-storage` exemption moves with it) |
| `src/platform/navigator.ts` | `src/infrastructure/federation/navigator.ts` |
| `src/pages/links.ts` | `src/shared/constants/links.ts` |
| `src/assets`, `src/theme`, `src/index.css`, `src/globals.d.ts` | `src/shared/ui/` (assets, theme, CSS), `src/shared/types/globals.d.ts` |
| — | `src/shared/i18n/en.json` (the shell's catalogue) |

Tests stay in `test/{unit,integration,e2e,browser,smoke}` (ADR 0008); their imports follow the moves. As implemented (#50), files keep the repository's camelCase names; the platform modules moved to `src/infrastructure/i18n/shellMessages.ts` too, and the App notices became widgets with props (plus `AppError`, #51).

## 5. Dependency cleanup plan

Enforced in CI with ESLint `no-restricted-imports` per layer (#47) and the arch-lint component map (#49), so the rules cannot drift. As enforced:

| Layer | May import | May not import |
|---|---|---|
| `domain/` | nothing but SDK types (ports) | React, browser APIs, SDK runtime, `application/`, `infrastructure/`, `presentation/` |
| `application/` | `domain/`, SDK types and pure helpers (`/problem` errors) | React, `presentation/`, `infrastructure/` (injected) |
| `infrastructure/` | `domain/`, `shared/i18n`, SDK subpaths | `presentation/`, `application/` |
| `presentation/` | pages: components, `domain/`, `application/` types (use cases passed in), `shared/`; features (the session screens): pages, components, `domain/`, `application/` types, `shared/i18n`, SDK `/auth` types; components: `shared/` only; widgets: `shared/i18n`, components | `infrastructure/`, `app/`, the SDK (as enforced: presentation gets its words through `shared/i18n` and its state as props, never an SDK hook), `fetch`, storage, `location`, `history`, `navigator` |
| `app/` | every layer except presentation and `shared/constants` (`bootstrap.tsx`); routes, providers and layouts only what they render or provide | — |

The SDK's lint plugin keeps its rules (public subpaths, no raw storage, no identity headers, no unsafe HTML). No npm dependency is added or removed by the restructure. `react-router-dom` stays (routes); no TanStack Query or Zustand (ADR 0002).

## 6. Migration roadmap

Each step is one PR, behaviour unchanged, every test and the browser and contract suites green; the public contract (routes, runtime config keys, manifest key `dashboard`, `/version.json`, the image) does not change.

| Step | Change | Fixes | Status |
|---|---|---|---|
| 1 | This assessment and the ADRs | Outputs 1–7 | Done (#45) |
| 2 | Move files to the target folders (§4); update imports, tests, docs and diagrams; no logic changes | V1 | Done (#50) |
| 3 | Domain contract + infrastructure storage for the remembered email; use cases for workspace resolution and password reset; screens call use cases | V2, V3 | Done (#46) |
| 4 | Layer import rules in ESLint (§5) | Keeps V1–V3 fixed | Done (#47, #49) |
| 5 | Shell namespace in the SDK `/i18n`; English catalogue; every user-facing string through `t` | V4 | Done (#48) |
| 6 | After every deployed `runtime.json` names `environment`: remove `__ENVIRONMENT__` / `PLATFORM_ENVIRONMENT` | V5 | Open (operators first) |
| 6b | The shell's metrics behind a domain contract in `infrastructure/telemetry/` (V6); a pinned Swagger and a schema-generated test for UM-T1 (V7, part) | V6, V7 | Done (2026-12-21) |
| 6c | Pin P-1, P-27 and notification-api contracts as their Swagger files become available | V7 | Open (IAM, Notification teams) |
| 7 | When the platform publishes them: adopt `platform-design-system` (ADR 0006); CloudFront + S3 hosting (ADR 0007) | Deviations | Open (platform) |

## 7. ADRs

| ADR | Decision |
|---|---|
| [0001](../adr/0001-shell-has-a-thin-domain.md) | The shell's domain layer holds only shell rules (role map) and contracts; it owns no business domain |
| [0002](../adr/0002-no-tanstack-query-or-zustand-in-the-shell.md) | No TanStack Query or Zustand in the shell |
| [0003](../adr/0003-sdk-platformprovider-is-the-telemetry-provider.md) | The SDK's `PlatformProvider` and initialisers are the `TelemetryProvider` |
| [0004](../adr/0004-runtime-config-schema-is-the-sdks.md) | The runtime config schema is the platform SDK's |
| [0005](../adr/0005-sdk-i18n-is-the-localisation-framework.md) | The SDK's `/i18n` is the localisation framework, not i18next |
| [0006](../adr/0006-shell-local-ui-until-platform-design-system.md) | Shell-local UI components until `platform-design-system` exists |
| [0007](../adr/0007-nginx-image-until-cloudfront.md) | The nginx image until CloudFront + S3; the release tarball is the S3 artefact |
| [0008](../adr/0008-tests-at-the-repository-root.md) | Tests stay in `test/` at the repository root |
| [0009](../adr/0009-shell-metrics-behind-a-domain-contract.md) | The shell's metrics are a domain contract implemented in `infrastructure/telemetry/` |
