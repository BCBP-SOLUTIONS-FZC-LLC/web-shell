// UI permissions of a platform operator, kept apart from `permissions` (IAM's closed tenant role set,
// `IAM_ROLES`): an operator is not a tenant member and has no session context (P-35). AuthZ Enrichment
// accepts the platform realm's issuer on `/api/v1/operator/*` only and injects `platform_operator` itself,
// so the shell sets this role on the subject from the realm alone (`useIsOperator`). A UI hint only: the
// gateway and the services authorise every request.
export const OPERATOR_ROLE = 'platform_operator'

type Permission = `${string}:${string}`

export const operatorPermissions: Record<typeof OPERATOR_ROLE, readonly Permission[]> = {
  platform_operator: ['read:platform', 'manage:platform'],
}
