// UM-T1 through the real ApiClient: the path, the token, the id escaped, the meter read from the body.
import { describe, expect, it } from 'vitest'
import { PlatformProblemTypes } from '@bcbp-solutions-fzc-llc/frontend-sdk/problem'
import { createTestPlatform, mockApi, mockProblem } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'
import { tokenQuotaSource, toTokenQuota } from '../../src/infrastructure/api/usage'

const view = (llm: Record<string, unknown>) => ({ tenant_id: 't-1', resources: { llm_tokens: llm, api_requests: { status: 'ok' } } })

describe('toTokenQuota', () => {
  it('reads the status, and what was used of the limit', () => {
    expect(toTokenQuota(view({ status: 'warning', used: 80, limit: 100 }))).toEqual({ status: 'warning', used: 80, limit: 100 })
    expect(toTokenQuota(view({ status: 'ok' }))).toEqual({ status: 'ok' })
  })

  it('an unlimited meter is unlimited whatever its status says', () => {
    expect(toTokenQuota(view({ status: 'ok', unlimited: true, used: 5 }))).toEqual({ status: 'unlimited', used: 5 })
  })

  it('drops a count that is not a whole usable number', () => {
    expect(toTokenQuota(view({ status: 'warning', used: -1, limit: 'many' }))).toEqual({ status: 'warning' })
    expect(toTokenQuota(view({ status: 'warning', used: Number.NaN, limit: Infinity }))).toEqual({ status: 'warning' })
  })

  it('refuses an answer without an LLM token meter', () => {
    for (const body of [null, 'x', [], {}, { resources: {} }, { resources: { llm_tokens: {} } }, view({ status: 4 })]) {
      expect(() => toTokenQuota(body)).toThrow('without an LLM token meter')
    }
  })
})

describe('tokenQuotaSource', () => {
  it('calls GET /tenants/:id/usage with the token, the id escaped and the abort signal', async () => {
    createTestPlatform()
    const seen: Request[] = []
    mockApi({ 'GET /v1/tenants/:id/usage': (req) => (seen.push(req), Response.json(view({ status: 'exceeded', used: 100, limit: 100 }))) })
    const ctrl = new AbortController()
    await expect(tokenQuotaSource.tokenQuota('t/1', ctrl.signal)).resolves.toEqual({ status: 'exceeded', used: 100, limit: 100 })
    await expect(tokenQuotaSource.tokenQuota('t-1')).resolves.toMatchObject({ status: 'exceeded' })
    expect(new URL(seen[0]!.url).pathname).toBe('/api/v1/tenants/t%2F1/usage')
    expect(seen[0]!.headers.get('authorization')).toMatch(/^Bearer /)
  })

  it('rejects on a body without the meter, and on a 404 TENANT_NOT_METERED (the use case ignores both)', async () => {
    createTestPlatform()
    mockApi({ 'GET /v1/tenants/:id/usage': () => Response.json({ resources: {} }) })
    await expect(tokenQuotaSource.tokenQuota('t-1')).rejects.toThrow('without an LLM token meter')
    // The platform's own 404 with the service's code, built with the SDK's helper, not by hand.
    mockApi({ 'GET /v1/tenants/:id/usage': () => mockProblem(PlatformProblemTypes.NotFound, { errorCode: 'TENANT_NOT_METERED' }) })
    await expect(tokenQuotaSource.tokenQuota('t-1')).rejects.toMatchObject({ status: 404, errorCode: 'TENANT_NOT_METERED' })
  })
})
