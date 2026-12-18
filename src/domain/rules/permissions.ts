// UI permissions per tenant-level role, read from the session context's `roles` (IAM P-35). These are
// UI hints only: the gateway and services authorise every request.
//
// Keys are IAM's closed role set (iam-org-membership LLD §5.4 P-35, rev 2.47): `member` (every active
// member), `tenant_owner`, `tenant_admin`, `tender_admin`. Department levels (`preparator`, `reviewer`,
// `approver`) are never roles; they are in `departments[].level`. Grants follow IAM's §10.4 and the IAM
// screen spec v0.1 §2.2 and §4.3, and must never exceed them:
// - members: any active member may view them; only `tenant_owner` or `tenant_admin` may manage them
//   (invite, edit, suspend, remove, departments).
// - granting or removing `tenant_owner` / `tenant_admin` (`manage:admin-roles`; the spec's
//   `manage:roles:admin` has two colons, which the SDK's roleMapAuthorizer rejects) and the tenant
//   settings block (`manage:tenant-settings`): owner only. IAM's code lets `tenant_admin` grant admin roles,
//   but the HLD (§6.4) says owner only; the UI follows the HLD until IAM-FE-Q14 is answered.
// - SSO, the delegation policy and the audit log: `tenant_admin` and `tenant_owner`. SSO also needs
//   the plan's feature flag, which the screens check; the role map does not.
// - restricted-tender access grants (`manage:tender-access`, TAC-1/2/3): `tender_admin` and above.
// - Workflow (workflow-product-screen-spec §4.3, §2.4; the services re-check every call):
//   `act:tasks` (claim, complete, send back; the service checks the assignment): every role.
//   `manage:workflow-runs` (reassign, the in-flight views): `tenant_admin` and `tenant_owner`; not `tender_admin`
//   (Execution admits only those two; WF-FE-Q5 / Q16 are open). `manage:workflows` (designer actions) and
//   `manage:connector-credentials`: `tenant_admin` and `tenant_owner`. `start:workflows` (start a Stage's
//   workflow, through Tender; WF-FE-Q4): `tender_admin` and above. `read:workflows` (the designer's read-only
//   screens): `tender_admin` and above, less than §4.3's "all": the product spec (§5, Workflows) shows the
//   designer to admins and, read-only, to Tender Admin, never to a plain member.
//   None is an IAM admin grant (`ADMIN_PERMISSIONS` leaves them out).
// - AI drafting (LLM spec §4.3): `use:ai-drafting` (Ask AI, regenerate, start and steer a generation run): every role.
//   R&G resolves the real grant per tender (LD-10); not an IAM admin grant; a read-only workspace still disables it in the remote.
//   Corpus (LLM spec §4.4): `read:knowledge-collections` and `read:collection-grants` (R&G P-3's role check):
//   `tender_admin` and above; `manage:collection-retention` (P-6): `tenant_admin` and `tenant_owner`.
// - Billing (Commercial spec §4.5; not IAM's, UI hints only): `read:billing`, `download:invoices` and
//   `manage:subscription`: `tenant_admin` and `tenant_owner`; `change:plan`, `cancel:subscription` and
//   `manage:payment-method`: `tenant_owner` only. None is an IAM admin grant (`ADMIN_PERMISSIONS` leaves them out).
// - tenders: not IAM's to decide. These grants are provisional until Tender Service confirms them.
export const IAM_ROLES = ['member', 'tenant_owner', 'tenant_admin', 'tender_admin'] as const

type Role = (typeof IAM_ROLES)[number]
type Permission = `${string}:${string}`

const MEMBER: readonly Permission[] = ['read:tender', 'read:members', 'act:tasks', 'use:ai-drafting']
const TENDER_ADMIN: readonly Permission[] = [
  ...MEMBER,
  'update:tender',
  'delete:tender',
  'manage:tender-access',
  'read:workflows',
  'start:workflows',
  'read:knowledge-collections',
  'read:collection-grants',
]
const BILLING_ADMIN: readonly Permission[] = ['read:billing', 'download:invoices', 'manage:subscription']
const BILLING_OWNER: readonly Permission[] = ['change:plan', 'cancel:subscription', 'manage:payment-method']
const TENANT_ADMIN: readonly Permission[] = [
  ...TENDER_ADMIN,
  ...BILLING_ADMIN,
  'manage:members',
  'manage:sso',
  'manage:delegation-policy',
  'read:audit',
  'manage:workflow-runs',
  'manage:workflows',
  'manage:connector-credentials',
  'manage:collection-retention',
]
// The signup owner usually holds tenant_owner without tenant_admin, so the owner gets every admin
// right plus the owner-only ones.
const TENANT_OWNER: readonly Permission[] = [...TENANT_ADMIN, 'manage:admin-roles', 'manage:tenant-settings', ...BILLING_OWNER]

export const permissions: Record<Role, readonly Permission[]> = {
  member: MEMBER,
  tender_admin: TENDER_ADMIN,
  tenant_admin: TENANT_ADMIN,
  tenant_owner: TENANT_OWNER,
}

/** IAM's admin grants in this map: the rights mfe-admin's screens (`/admin/*`) are for. */
const WORKFLOW_ADMIN: readonly Permission[] = ['manage:workflow-runs', 'manage:workflows', 'manage:connector-credentials']
export const ADMIN_PERMISSIONS: readonly Permission[] = TENANT_OWNER.filter((p) => !TENDER_ADMIN.includes(p) && !WORKFLOW_ADMIN.includes(p) && !BILLING_ADMIN.includes(p) && !BILLING_OWNER.includes(p))

/** What shows the Workflows entry in the sidebar: the designer's read access (a member has none). */
export const WORKFLOWS_ENTRY = { action: 'read', resource: 'workflows' } as const

/**
 * What shows the Admin entry point in the shell's sidebar. mfe-admin's rule (`useAdminAccess`) is
 * `manage:members` or any admin permission; in this map every role holding an admin grant holds
 * `manage:members` (test/unit/platform-misc.test.tsx proves it), so this one check is the same rule.
 */
export const ADMIN_ENTRY = { action: 'manage', resource: 'members' } as const

/** What a billing link or page checks: the right to read billing (a tenant admin or owner). */
export const BILLING_ENTRY = { action: 'read', resource: 'billing' } as const
