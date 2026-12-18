# The operator deployment

The platform operator console (`mfe-operator`, spec screens O1 to O4) runs in **this shell's image, deployed a second time at its own origin** (option B of the operator handoff). The tenant deployment is unchanged and lists no `operator` remote.

**Needs SDK `1.0.0-alpha.11` or later** (operator workspace support, `auth.operatorRealm`). The three packages are pinned to `1.0.0-alpha.12` on `main` and in `v0.7.0`, `v0.7.1`, `v0.8.0` and `v0.8.1` (`v0.6.0`: alpha.11, 2026-12-04); a shell built on an older SDK refuses the key.

## What makes it an operator deployment

`auth.operatorRealm` in that deployment's `runtime.json`. Nothing else switches the mode; the tenant deployment never sets it.

```json
"auth": {
  "idpOrigin": "https://auth.bcbpsolutions.com",
  "operatorRealm": "bcbp-platform",
  "operatorClientId": "platform-web",
  "scopes": ["openid"],
  "idleTimeoutMs": 1800000,
  "redirectPath": "/auth/callback"
}
```

`operatorClientId` must equal Realm Provisioner's `PLATFORM_WEB_CLIENT_ID` (default `platform-web`). The operator origin must be given to IAM for each environment: the client's redirect URI (`<origin>/auth/callback`) and post-logout URI (`<origin>/`) are exact.

## What the page does differently (`src/app/bootstrap/operator.tsx`)

| | Tenant deployment | Operator deployment |
|---|---|---|
| Sign-in | email or workspace, PUB-1, `tenant-<slug>` or `trial` | one button, "Sign in as platform operator", to the operator realm; never an automatic redirect (first visit, sign-out, expiry and a wrong device clock all wait for the click) |
| After sign-in | P-35, `rememberWorkspace`, `/t/<slug>/` | none of them: an operator has no session context by design |
| Routes | `/t/<slug>/dashboard`, `/tenders`, … | `/operator/*` (the `operator` remote, no props) and `/operator/billing/*` (the `billing-operator` remote, `ownerDomain: billing`, beside a second main menu, **Billing**: Shortfalls, Reconciliation, Price book, Certifications, Reports); anything else goes to `/operator` |
| Frame | sidebar, top bar, banners, "context unavailable" notice | the same sidebar (two main menus: **Operator**, with a sub-menu of Tenants, Ownerless, Departments, Plans linking to `/operator/tenants`, `/ownerless`, `/departments`, `/plans`, current outside `/operator/billing`, and **Billing**, with Shortfalls, Reconciliation, Price book, Certifications, Reports under `/operator/billing/`; title "Operator console") and top bar (user menu, Sign out); no banners, no notice, no environment badge; the collapsed state is not saved. `--shell-sidebar-width` and `--shell-header-height` are published as in the tenant deployment, and `html[data-shell-frame="operator"]` is set while the frame is mounted: mfe-operator draws its own header and menu only when the attribute is absent (standalone, an older shell) |
| Refusal screens | wrong workspace, workspace unavailable, not found | never shown; the SDK refuses any workspace but the operator one |
| Role map | `permissions` (`IAM_ROLES`) | `operatorPermissions` (`platform_operator`: `read:platform`, `manage:platform`), apart from IAM's closed tenant set |

The role is a UI hint taken from the realm alone: AuthZ Enrichment accepts the platform realm's issuer on `/api/v1/operator/*` only and injects `platform_operator` itself, and the gateway authorises every request.

## Deploying it

| Item | Value |
|---|---|
| Image | the same `web-shell` image; its `runtime.json` is mounted per environment |
| Manifest | lists the `operator` remote only (`ownerDomain: iam`, `integrity` sha384) |
| `allowedOrigins` | the `mfe-operator` origin only |
| CSP | as the tenant shell's (`docs/hosting-without-cloudfront.md`): `form-action` allows the IdP origin for the global sign-out POST |
| nginx / ingress | `/api`, `/otel`, `/csp-report`, `/config`, `/remotes/operator/`. Under `/api/v1/operator/`, only the prefix `/api/v1/operator/generations` goes to Retrieval & Generation (its one operator route, W-8); every other `/api/v1/operator/*` stays with IAM and Commercial. A prefix match on all of `/api/v1/operator` would swallow their routes |
| IAM | the operator origin registered as the `platform-web` client's redirect and post-logout URI |

## Local development

`DEV_OPERATOR=1 npm run dev` serves `config/runtime.operator.local.json` and `config/remotes.operator.local.json` (the `operator` remote on `http://localhost:5009`). The local Keycloak needs the `bcbp-platform` realm and the `platform-web` client with redirect URI `http://localhost:5001/auth/callback`.

## Open

- The operator's step-up window: IAM has not decided where it comes from. `auth.operatorMfaFreshnessSeconds` is the SDK's interim; the shell sets none.
- Hostname, DNS and ingress per environment (platform deployment).
- The operator contract spec (`test/browser/operator-contract.spec.ts`, part of `npm run test-contract`) needs a real `mfe-operator` build to run against.
