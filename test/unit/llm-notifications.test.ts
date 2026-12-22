import { describe, expect, it } from 'vitest'
import { DRAFTING_HOME, LLM_EVENT_NAMES, MAX_LLM_UPDATES, addLlmUpdate, parseLlmEvent, toEvidenceTier, type LlmUpdate } from '../../src/domain/rules/llmNotifications'
import { envelope, frames, ids } from '../fixtures/llmEvents'

const parse = (name: string, data: string) => parseLlmEvent(name, data)!

describe('the LLM events the bell subscribes to', () => {
  it('names the five generation events the gateway forwards as llm.<Type>', () => {
    expect(LLM_EVENT_NAMES).toEqual(['llm.OutlineReady', 'llm.GenerationCompleted', 'llm.ArtefactRegenerated', 'llm.GenerationFailed', 'llm.GenerationSuspended'])
  })
})

describe('evidence tiers (spec §2.3, LLM-UX-2)', () => {
  it('keeps the four values and reads anything else as "not graded", never as good', () => {
    for (const t of ['NOT_COMPUTED', 'INSUFFICIENT', 'PARTIAL', 'SUPPORTED']) expect(toEvidenceTier(t)).toBe(t)
    for (const v of [undefined, null, '', 'supported', 'EXCELLENT', 3, {}]) expect(toEvidenceTier(v)).toBe('NOT_COMPUTED')
  })
})

describe('parseLlmEvent', () => {
  it('OutlineReady: the sections and the expiry, opening the Drafting home (the event has no generation_id)', () => {
    expect(parse('llm.OutlineReady', frames.outlineReady())).toMatchObject({ kind: 'outline-ready', sections: 6, expires: '2026-12-24T09:00:00Z', link: DRAFTING_HOME })
  })

  it('GenerationCompleted: the tier, the gaps and the failed sections, opening the run (C11)', () => {
    expect(parse('llm.GenerationCompleted', frames.completed())).toMatchObject({
      kind: 'completed', subject: 'document', tier: 'PARTIAL', gaps: 2, failed: 1, dedupe: ids.VERSION, link: `/drafting/tenders/${ids.TENDER}/generations/${ids.RUN}`,
    })
  })

  it('GenerationCompleted: no gaps or failures reported reads 0, and an unknown tier "not graded"', () => {
    expect(parse('llm.GenerationCompleted', frames.completed({ sections_gap: null, sections_failed: undefined, evidence_tier: 'GOOD', kind: 'novel' }))).toMatchObject({ gaps: 0, failed: 0, tier: 'NOT_COMPUTED', subject: 'unknown' })
  })

  it('ArtefactRegenerated: the tier, opening the Drafting home (the event has no section ref for C9c)', () => {
    expect(parse('llm.ArtefactRegenerated', frames.regenerated())).toMatchObject({ kind: 'regenerated', tier: 'SUPPORTED', dedupe: ids.VERSION, link: DRAFTING_HOME })
  })

  it('GenerationFailed: the reason, and the run when the event names it', () => {
    expect(parse('llm.GenerationFailed', frames.failed())).toMatchObject({ kind: 'failed', reason: 'inference_unavailable', link: `/drafting/tenders/${ids.TENDER}/generations/${ids.RUN}` })
    expect(parse('llm.GenerationFailed', frames.failed({ reason: 'a-new-reason' }))).toMatchObject({ reason: 'unknown' })
  })

  it('GenerationSuspended: the reason', () => {
    expect(parse('llm.GenerationSuspended', frames.suspended())).toMatchObject({ kind: 'suspended', reason: 'quota_exhausted' })
  })

  it('falls back to the Drafting home when the tender or the run is missing, never a guessed screen', () => {
    expect(parse('llm.GenerationCompleted', frames.completed({ tender_id: null }))).toMatchObject({ link: DRAFTING_HOME })
    expect(parse('llm.GenerationFailed', frames.failed({ generation_id: null }))).toMatchObject({ link: DRAFTING_HOME })
    expect(parse('llm.GenerationSuspended', frames.suspended({ tender_id: undefined }))).toMatchObject({ link: DRAFTING_HOME })
  })

  it('puts an id in a path only when it is plain: a value with / ? # or .. is not used', () => {
    for (const bad of ['../admin', 'a/b', 'a?b=1', 'a#b', '', ' ', 'x'.repeat(200)]) {
      expect(parse('llm.GenerationCompleted', frames.completed({ generation_id: bad })).link).toBe(DRAFTING_HOME)
    }
  })

  it('drops what is not what it says it is, without throwing', () => {
    const ok = frames.completed()
    expect(parseLlmEvent('workflow.WorkflowTaskCreated', ok)).toBeUndefined()
    expect(parseLlmEvent('llm.Unknown', ok)).toBeUndefined()
    expect(parseLlmEvent('llm.GenerationCompleted', 'not json')).toBeUndefined()
    expect(parseLlmEvent('llm.GenerationCompleted', '[]')).toBeUndefined()
    expect(parseLlmEvent('llm.GenerationCompleted', JSON.stringify({ id: 'e', time: 't', data: null }))).toBeUndefined()
    // the envelope's type disagrees with the frame's name
    expect(parseLlmEvent('llm.GenerationCompleted', frames.failed())).toBeUndefined()
    // an envelope without an id or a time
    expect(parseLlmEvent('llm.GenerationCompleted', envelope('GenerationCompleted', {}, { id: undefined }))).toBeUndefined()
    expect(parseLlmEvent('llm.GenerationCompleted', envelope('GenerationCompleted', {}, { time: '' }))).toBeUndefined()
  })

  it('drops an event without what its schema requires', () => {
    expect(parseLlmEvent('llm.OutlineReady', frames.outlineReady({ gate_expires_at: undefined }))).toBeUndefined()
    expect(parseLlmEvent('llm.OutlineReady', frames.outlineReady({ section_count: '6' }))).toBeUndefined()
    expect(parseLlmEvent('llm.GenerationCompleted', frames.completed({ artefact_version_id: undefined }))).toBeUndefined()
    expect(parseLlmEvent('llm.ArtefactRegenerated', frames.regenerated({ artefact_version_id: '' }))).toBeUndefined()
    expect(parseLlmEvent('llm.GenerationFailed', frames.failed({ reason: undefined }))).toBeUndefined()
    expect(parseLlmEvent('llm.GenerationSuspended', frames.suspended({ reason: undefined }))).toBeUndefined()
    expect(parseLlmEvent('llm.GenerationCompleted', frames.completed({ artefact_id: undefined }))).toBeUndefined()
  })

  it('reads an envelope that leaves its own type out (the frame name decides)', () => {
    expect(parseLlmEvent('llm.GenerationSuspended', frames.suspended() && JSON.stringify({ ...JSON.parse(frames.suspended()), type: undefined }))).toMatchObject({ kind: 'suspended' })
  })
})

describe('addLlmUpdate', () => {
  const completed = () => parse('llm.GenerationCompleted', frames.completed())
  const regenerated = () => parse('llm.ArtefactRegenerated', frames.regenerated())

  it('puts the newest first', () => {
    const a = completed()
    const b = parse('llm.GenerationFailed', frames.failed())
    expect(addLlmUpdate(addLlmUpdate([], a), b).map((u) => u.id)).toEqual([b.id, a.id])
  })

  it('ignores a frame it already has (a redelivery after a reconnect): the same list, not a copy', () => {
    const list = addLlmUpdate([], completed())
    expect(addLlmUpdate(list, list[0]!)).toBe(list)
  })

  it('shows GenerationCompleted and ArtefactRegenerated of one version once: the completed one wins, in either order', () => {
    const a = addLlmUpdate(addLlmUpdate([], regenerated()), completed())
    expect(a.map((u) => u.kind)).toEqual(['completed'])
    const b = addLlmUpdate(addLlmUpdate([], completed()), regenerated())
    expect(b.map((u) => u.kind)).toEqual(['completed'])
  })

  it('drops a second GenerationCompleted of the same version (a new envelope id, the same version)', () => {
    const first = addLlmUpdate([], completed())
    expect(addLlmUpdate(first, completed())).toBe(first)
  })

  it('keeps ArtefactRegenerated events of different versions apart', () => {
    const other = parse('llm.ArtefactRegenerated', frames.regenerated({ artefact_version_id: 'v-other' }))
    expect(addLlmUpdate(addLlmUpdate([], regenerated()), other)).toHaveLength(2)
  })

  it(`keeps the newest ${MAX_LLM_UPDATES}`, () => {
    let list: readonly LlmUpdate[] = []
    for (let i = 0; i < MAX_LLM_UPDATES + 5; i++) list = addLlmUpdate(list, parse('llm.GenerationSuspended', frames.suspended()))
    expect(list).toHaveLength(MAX_LLM_UPDATES)
  })
})
