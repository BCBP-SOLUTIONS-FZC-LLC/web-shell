# Runbook: users are refused their workspace, or the session context will not load

**Alerts:** `WebShellWorkspaceRefusals` and `WebShellSessionContextFailing` (proposed; ops deploys them, [docs/observability.md](observability.md) has the expressions; the second reads the SDK's Tier 1 failure counter by route). Both read the shell's own metrics, which under v1's essential-only consent are recorded in the page but **not exported**: until a consent manager grants the category the exporter needs, watch the log events in the last section instead.

## Signal

| Metric | Label | What it counts |
|---|---|---|
| `portal_web_shell_workspace_refusals_total` | `reason` | One per refusal screen shown instead of the app |
| `portal_web_shell_ready_seconds` | `outcome` | Seconds until the app was drawn (`rendered`) or a refusal screen replaced it (`refused`) |

## What each reason means

| `reason` | IAM answer (P-35) | Normal? | Look at |
|---|---|---|---|
| `trial_expired` | `403 TENANT_TRIAL_EXPIRED` | Yes: a trial ended. A burst means many trials ending together, or IAM wrongly expiring them | IAM tenant lifecycle (trial end dates), Commercial conversion |
| `tenant_unavailable` | `403 TENANT_SUSPENDED`, `404 TENANT_NOT_FOUND` | Rare. A burst for one environment means a mass suspension or a lookup failing | IAM Org & Membership, Commercial (a cancelled subscription ending its grace period) |
| `member_paused` | `403 MEMBER_SUSPENDED`, `DENY_MEMBER_SUSPENDED` | Yes, a user at a time | IAM membership; a burst means a policy or sync change |
| `no_access` | `403 DENY_UNRESOLVABLE_SUBJECT`, `404 MEMBER_NOT_FOUND` | Some, after an invitation lags (the shell asks once more after 5 s) | IAM membership caches, the gateway's subject resolution |
| `load_failed` | P-35 failed for a **trial** session with a slug after the retries (a 5xx, a timeout, the network): the app never renders there, because the workspace cannot be checked | **No.** This is an outage seen from the browser | IAM P-35 (`/api/v1/me/session-context`) availability and latency, the gateway |
| `wrong_workspace` | A trial session or a refreshed context belongs to another workspace than the page's | **No**, apart from a user opening a link while signed in elsewhere | A sign-in through an invitation into another tenant; a gateway or cache mixing contexts |

`ready_seconds` with `outcome="refused"` rising together with the SDK's `platform_web_http_client_failures_total{route="/v1/me/session-context"}` is P-35 failing; `outcome="rendered"` slowing alone is the bundle, the config or the manifest (the SDK's `platform_web_remote_load_seconds` shows the remote).

## Triage

1. Which `reason`, which `environment`: one reason across an environment is a platform cause; a trickle is users.
2. `load_failed`, or the SDK's `platform_web_http_client_failures_total{route="/v1/me/session-context"}` rising: check IAM P-35 first (this is the path every sign-in takes), then the gateway.
3. `wrong_workspace`: ask whether an invitation or link was opened in a signed-in browser; if it is many users, hold the next release and look at the gateway's identity headers.
4. Nothing to fix in the shell for the user states (`trial_expired`, `member_paused`, `no_access`): the screens already offer Sign out and Switch workspace.

## Log events (alertable today)

`session context unavailable` (each failed attempt carries `attempt`), `session context refresh failed`, `workspace status unavailable`, `token quota unavailable`, `unread notifications unavailable`: warnings, which stay in the page under v1 consent (they are not essential). The error `the app could not start` does leave the page: see [the start-up runbook](runbook-startup-failure.md).
