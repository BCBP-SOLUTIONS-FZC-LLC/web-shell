// Envelopes as the Workflow Stream Gateway forwards them (llm_swagger/02-workflow-stream-gateway Envelope; the
// payloads follow llm_swagger/01-llm-retrieval-generation/events/*.json), for the bell's tests.
const ARTEFACT = '0197e5a0-0000-7000-8000-0000000000a1'
const TENDER = '0197e5a0-0000-7000-8000-0000000000b2'
const RUN = '0197e5a0-0000-7000-8000-0000000000c3'
const VERSION = '0197e5a0-0000-7000-8000-0000000000d4'
const RECIPIENTS = [{ kind: 'user', id: '0197e5a0-0000-7000-8000-0000000000e5' }]

export const ids = { ARTEFACT, TENDER, RUN, VERSION }

let n = 0
export function envelope(type: string, data: Record<string, unknown>, over: Record<string, unknown> = {}): string {
  n += 1
  return JSON.stringify({ id: `0197e5a1-0000-7000-8000-${String(n).padStart(12, '0')}`, type, source: 'llm-retrieval-generation', time: '2026-12-19T09:00:00Z', specversion: '1', tenant_id: 't-1', data: { recipients: RECIPIENTS, ...data }, ...over })
}

export const frames = {
  outlineReady: (over: Record<string, unknown> = {}) =>
    envelope('OutlineReady', { artefact_id: ARTEFACT, principal_id: 'u-1', outline_version: 1, section_count: 6, gate_expires_at: '2026-12-24T09:00:00Z', tender_id: TENDER, ...over }),
  completed: (over: Record<string, unknown> = {}) =>
    envelope('GenerationCompleted', {
      artefact_id: ARTEFACT, artefact_version_id: VERSION, version_no: 1, principal_id: 'u-1', kind: 'document', minted_reason: 'generation', origin: 'generated',
      evidence_tier: 'PARTIAL', completeness: 'complete', delivery: 'delivered', section_count: 6, tender_id: TENDER, generation_id: RUN, sections_gap: 2, sections_failed: 1, ...over,
    }),
  regenerated: (over: Record<string, unknown> = {}) =>
    envelope('ArtefactRegenerated', { artefact_id: ARTEFACT, artefact_version_id: VERSION, version_no: 2, base_version_id: 'v-1', principal_id: 'u-1', scope: 'section', origin: 'regenerated', evidence_tier: 'SUPPORTED', completeness: 'complete', tender_id: TENDER, ...over }),
  failed: (over: Record<string, unknown> = {}) =>
    envelope('GenerationFailed', { artefact_id: ARTEFACT, principal_id: 'u-1', reason: 'inference_unavailable', sections_complete: 2, sections_total: 6, sections_durable: true, tender_id: TENDER, generation_id: RUN, ...over }),
  suspended: (over: Record<string, unknown> = {}) =>
    envelope('GenerationSuspended', { artefact_id: ARTEFACT, generation_id: RUN, principal_id: 'u-1', reason: 'quota_exhausted', sections_complete: 2, sections_total: 6, tender_id: TENDER, ...over }),
}
