# web-shell hand-off: open items by owner (2026-12-02)

| | |
|---|---|
| From | `web-shell` (frontend platform team) |
| Covers | The `mfe-signup` hand-off, IAM's reply to it (2026-12-01), the Workflow product spec §4.3, `mfe-dashboard`'s permission ask |
| Code | PR "workflow permissions" (`feat/workflow-permissions`) and PR "IAM and sign-up handoffs" (`feat/iam-alignment`, stacked on the first); PR 95 (sign-up link, framed) is merged |
| Detail | LLD §4.3, §7.1, §15 #25; CHANGELOG `[Unreleased]`; reply to IAM: `frontend/web-shell-reply-to-iam-signup-reply.md` |

## What web-shell has done (waiting for review and a release)

| Change | Where |
|---|---|
| Six workflow permissions in the role map: `act:tasks` (every role); `manage:workflow-runs`, `manage:workflows`, `manage:connector-credentials` (`tenant_admin`, `tenant_owner`); `start:workflows`, `read:workflows` (`tender_admin` and above) | `src/domain/rules/permissions.ts` |
| Sidebar shows Workflows only with `read:workflows` | `src/app/routes/App.tsx` |
| "You don't have access" offers Try again and says the workspace may still be being set up | `session-screens`, `en.json` |
| User menu stays for a user with neither name nor email | `AppTopBar.tsx` |
| Stream routing needs documented | `docs/hosting-without-cloudfront.md` |

## Decisions recorded 2026-12-04 (Product; IAM O&M's reply accepted)

| Item | Decision |
|---|---|
| 1 A4 | Realm Provisioner answered 2026-12-04: not delivered at the first sign-in; fix RP-D33 (PR #67) merged, **not deployed, date to be confirmed**; existing owners not backfilled; later grants use the event path. Until the deploy: not proven delivered, owners admitted without MFA |
| 2 IAM §7 | IAM accepted the correction and will edit its text; our reply file need not be sent |
| 3 G-3 | Keep the "no access" screen, Try again and wording; no longer automatic wait |
| 5 `read:workflows` | Admins and above only; no change |
| 6 `tender_admin` run control | Not granted; only if Product assigns Tender Admin operational recovery, then Execution first |
| 8 `platform_operator` | Do not drop; the claim source is Realm Provisioner's or the gateway's to define |

## Open items

| # | Item | Owner | Needed by | Blocks |
|---|---|---|---|---|
| 1 | **A4 (MFA enrolment): which is true?** Product says it is release-blocking and not delivered; IAM says Keycloak already enforces it for a new owner through `requires-mfa`, except on a sign-in inside the first seconds. Owner and date if it is not delivered | Product (IAM workstream) with IAM O&M and Realm Provisioner | Before public onboarding | Wording of the sign-up page's A1.5; LLD §15 #25 |
| 2 | **Correct IAM's reply §7.** It describes a "workspace being set up" screen and 6/12/24 s retries that web-shell does not have | IAM O&M (send them `web-shell-reply-to-iam-signup-reply.md`) | Before the sign-up page's copy is frozen | G-3 support runbook |
| 3 | **G-3 (sign-in before the membership exists).** Normally seconds; in the failure cases the owner waits up to 48 h for the reap. web-shell shows "no access" with Try again after about 5 s. Decide whether a longer automatic window is wanted | IAM O&M (backstop), Product (the screen) | Before public onboarding | Owner's first sign-in |
| 4 | **G-13: owner profile missing** ("Unknown user"). web-shell's header already tolerates it | IAM User Profile and Event Consumer | Open | Owner's first screen text in `mfe-me` |
| 5 | **`read:workflows` for plain members.** web-shell gives it to `tender_admin` and above (the product spec shows the designer to admins, read-only to Tender Admin); the Workflow spec §4.3 says "all". One line in `permissions.ts` | Product, Workflow team | Before `mfe-workflow-designer` ships | Who sees the Workflows entry |
| 6 | **`manage:workflow-runs` for `tender_admin`** (WF-FE-Q5, Q16): Execution admits only the two admin roles | Workflow team (Execution), Tender | Open | Tender Admin interventions |
| 7 | **`start:workflows` through Tender** (WF-FE-Q4) | Workflow team, Tender | Open | C7 start |
| 8 | **`platform_operator`** is in Workflow's Swagger (global modules and starters) but not in IAM's closed role set; no claim source (WF-FE-Q11) | IAM (claims), Workflow team | Open | Operator console, not web-shell |
| 9 | **Release web-shell** with the permissions before `mfe-dashboard` enables Claim and Send back in an environment | web-shell, then `mfe-dashboard` | After both PRs merge | Dashboard task actions |
| 10 | **Per environment:** set `flags["signup.url"]` in each `runtime.json`; add the sign-up origin to the CSP's `frame-src`; the sign-up host allows the app origin in `frame-ancestors` | Deploy pipeline / CloudFront owner, `mfe-signup` | Before the sign-up link is shown | The "Start a free trial" link |
| 11 | **Stream route:** route `/api/v1/stream` to the Stream Gateway with no buffering and timeouts above the 15 s heartbeat (`docs/hosting-without-cloudfront.md`) | Deploy pipeline / CloudFront owner, Workflow Stream Gateway | Before live updates are enabled | Live task updates |
| 12 | **`auth.signUpUrl` in the SDK** is no longer asked for: PR 95 reads the URL from `flags["signup.url"]` | none | Closed | None |

## What web-shell does not own

PKCE and tokens (SDK), MFA enrolment and password rules (Keycloak, IAM), the sign-up page (`mfe-signup`), the task inbox and its actions (`mfe-dashboard`), the workflow designer (`mfe-workflow-designer`), each environment's runtime config, manifest and CSP.
