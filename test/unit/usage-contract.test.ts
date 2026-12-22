// The contract behind the quota banner: Usage & Metering UM-T1 (Frontend Architecture Constitution: contract tests, API
// schema validation). The Swagger is pinned in test/fixtures/contracts/ (a frontend copy, as mfe-billing pins it:
// contracts/usage-metering/swagger.json, added 15 Dec 2026): re-pin it, and update the hash below, when the service changes.
// The adapter (infrastructure/api/usage.ts) is checked against it, not against a body written to suit it.
// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toTokenQuota } from '../../src/infrastructure/api/usage'

const file = join(import.meta.dirname, '..', 'fixtures', 'contracts', 'commercial-usage-metering.swagger.json')
const raw = readFileSync(file)
const spec = JSON.parse(raw.toString('utf8')) as {
  swagger: string
  paths: Record<string, { get?: { responses: Record<string, { schema?: { $ref: string } }> } }>
  definitions: Record<string, { type?: string; enum?: unknown[]; properties?: Record<string, { type?: string; $ref?: string; enum?: unknown[] }> }>
}

/** A value that satisfies a Swagger 2.0 schema: the first enum value, else a typed placeholder, objects by their properties. */
function sample(schema: { type?: string; $ref?: string; enum?: unknown[]; properties?: Record<string, never> }): unknown {
  if (schema.$ref) return sample(spec.definitions[schema.$ref.replace('#/definitions/', '')] as never)
  if (schema.enum) return schema.enum[0]
  switch (schema.type) {
    case 'object':
      return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, v]) => [k, sample(v as never)]))
    case 'integer':
    case 'number':
      return 7
    case 'boolean':
      return true
    case 'array':
      return []
    default:
      return 'warning'
  }
}

describe('UM-T1 `GET /api/v1/tenants/{id}/usage` (pinned Swagger)', () => {
  it('is the pinned document', () => {
    expect(createHash('sha256').update(raw).digest('hex')).toBe('1d3c9b8f111c940c4d5c0a2443ba07fd5f5a8e53c46b81da25b84c78178d13a4')
    expect(spec.swagger).toBe('2.0')
  })

  it('has the route the adapter calls (/v1/tenants/:id/usage under the API base /api), answering a UsageView', () => {
    const get = spec.paths['/api/v1/tenants/{id}/usage']?.get
    expect(get?.responses['200']?.schema?.$ref).toBe('#/definitions/domain.UsageView')
  })

  it('names the fields the adapter reads, with the types it accepts: resources.llm_tokens.{status, used, limit, unlimited}', () => {
    const view = spec.definitions['domain.UsageView']!
    expect(view.properties?.resources?.$ref).toBe('#/definitions/domain.ViewResources')
    expect(spec.definitions['domain.ViewResources']!.properties?.llm_tokens?.$ref).toBe('#/definitions/domain.TokenUsage')
    const tokens = spec.definitions['domain.TokenUsage']!.properties!
    expect(tokens.status?.type).toBe('string')
    expect(tokens.used?.type).toBe('integer')
    expect(tokens.limit?.type).toBe('integer')
    expect(tokens.unlimited?.type).toBe('boolean')
  })

  it('reads a body generated from the contract\'s own schema, and the meter says "unlimited" when the contract says so', () => {
    const body = sample({ $ref: '#/definitions/domain.UsageView' }) as { resources: { llm_tokens: Record<string, unknown> } }
    expect(body.resources.llm_tokens).toMatchObject({ status: expect.any(String), used: expect.any(Number), limit: expect.any(Number), unlimited: true })
    expect(toTokenQuota(body)).toEqual({ status: 'unlimited', used: 7, limit: 7 })
    body.resources.llm_tokens.unlimited = false
    expect(toTokenQuota(body)).toEqual({ status: 'warning', used: 7, limit: 7 })
  })
})
