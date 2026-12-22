// What the quota banner reads about the workspace's LLM tokens: Usage & Metering UM-T1. The shell defines this port;
// infrastructure/api/usage.ts implements it.

/** The LLM token meter of UM-T1 (`resources.llm_tokens`), only the fields the shell uses. */
export interface TokenQuota {
  /** `ok`, `warning` (80 % or more used), `exceeded` (100 %), `unlimited`; a value this build does not know shows nothing. */
  status: string
  used?: number
  limit?: number
}

export interface TokenQuotaSource {
  /** `GET /api/v1/tenants/:id/usage`: owner and tenant admin only. Rejects on any failure, including `404 TENANT_NOT_METERED`. */
  tokenQuota(tenantId: string, signal?: AbortSignal): Promise<TokenQuota>
}
