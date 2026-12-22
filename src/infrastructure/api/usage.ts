// Usage & Metering over the SDK's ApiClient: UM-T1 `GET /api/v1/tenants/:id/usage` (owner and tenant admin), for the
// quota banner. The SDK sends the Bearer token; the gateway adds the identity headers, so none is set here.
import { createApiClient } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import type { TokenQuota, TokenQuotaSource } from '../../domain/repositories/tokenQuota'

/** UM-T1's `UsageView`, only what the banner reads. */
export interface UsageViewResponse {
  resources?: { llm_tokens?: { status?: unknown; used?: unknown; limit?: unknown; unlimited?: unknown } }
}

/** The LLM token meter of a `UsageView`; a body without one is a failed call. */
export function toTokenQuota(r: unknown): TokenQuota {
  const meter = (typeof r === 'object' && r !== null ? (r as UsageViewResponse) : {}).resources?.llm_tokens
  if (!meter || typeof meter.status !== 'string') throw new Error('Usage & Metering answered without an LLM token meter')
  const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? { v } : undefined)
  const used = number(meter.used)
  const limit = number(meter.limit)
  return { status: meter.unlimited === true ? 'unlimited' : meter.status, ...(used ? { used: used.v } : {}), ...(limit ? { limit: limit.v } : {}) }
}

// Created on first use: createApiClient reads the runtime config, which the bootstrap loads first.
let api: ReturnType<typeof createApiClient> | undefined
const client = () => (api ??= createApiClient())

export const tokenQuotaSource: TokenQuotaSource = {
  async tokenQuota(tenantId, signal) {
    // One request per ask: the use case spaces its own asks, so the client does not retry.
    const res = await client().get<unknown>('/v1/tenants/:id/usage', { params: { id: tenantId }, retry: false, ...(signal ? { signal } : {}) })
    return toTokenQuota(res.data)
  },
}
