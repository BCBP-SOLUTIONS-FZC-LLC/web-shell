// The LLM notifications of the bell (LLM Product and Screen Specification v0.6.1, H1): what an `llm.<Type>`
// frame from the Workflow Stream Gateway says, in a form the bell can render. Pure: no text (presentation maps a
// kind to words), no browser. Unconfirmed against a live gateway (LLM-FE-Q14): the frame names `llm.<Type>` and the
// envelope's `data` carrying the R&G event payload are assumptions taken from the schemas in
// llm_swagger/01-llm-retrieval-generation/events/*.json and the gateway's Envelope.
//
// Never invent what the event does not carry: an unknown evidence tier reads "Not graded", a missing id gives the
// Drafting home as the link, not a guessed screen, and a frame that is not what it says it is, is dropped.

/** The R&G event types the bell shows, as the gateway's `<service>.<type>` frame names them without `llm.`. */
export const LLM_EVENT_TYPES = ['OutlineReady', 'GenerationCompleted', 'ArtefactRegenerated', 'GenerationFailed', 'GenerationSuspended'] as const
export type LlmEventType = (typeof LLM_EVENT_TYPES)[number]

/** The frame names to subscribe to (EventSource has no wildcard). */
export const LLM_EVENT_NAMES: readonly string[] = LLM_EVENT_TYPES.map((t) => `llm.${t}`)

/** What the bell keeps: the newest first, this many. */
export const MAX_LLM_UPDATES = 20

/** The four evidence tiers (spec §2.3), lowest first. Anything else reads as `NOT_COMPUTED`: never positive. */
export type EvidenceTier = 'NOT_COMPUTED' | 'INSUFFICIENT' | 'PARTIAL' | 'SUPPORTED'
const TIERS: readonly string[] = ['NOT_COMPUTED', 'INSUFFICIENT', 'PARTIAL', 'SUPPORTED']

/** The tier of a value from the wire; "Not graded" for a missing, unknown or non-string one (spec LLM-UX-2). */
export function toEvidenceTier(value: unknown): EvidenceTier {
  return typeof value === 'string' && TIERS.includes(value) ? (value as EvidenceTier) : 'NOT_COMPUTED'
}

/** What was generated (`ArtefactKind`); the event carries no title, so the bell names the kind. */
export type LlmSubject = 'answer' | 'section_draft' | 'document' | 'extraction' | 'unknown'
const SUBJECTS: readonly string[] = ['answer', 'section_draft', 'document', 'extraction']

/** Why a run ended without a version (`RunFailureReason`); `unknown` for a value this build does not know. */
export type LlmFailureReason =
  | 'scope_revoked'
  | 'quota_exhausted'
  | 'inference_unavailable'
  | 'residency_capacity'
  | 'artefact_store_unwritable'
  | 'gate_expired'
  | 'schema_violation'
  | 'tenant_suspended'
  | 'internal'
  | 'unknown'
const REASONS: readonly string[] = [
  'scope_revoked',
  'quota_exhausted',
  'inference_unavailable',
  'residency_capacity',
  'artefact_store_unwritable',
  'gate_expired',
  'schema_violation',
  'tenant_suspended',
  'internal',
]

export type LlmUpdate = {
  /** The envelope's id (UUID v7): one frame, one id. */
  id: string
  /** When it happened (RFC 3339): the envelope's `time`. */
  at: string
  /** A router path under the workspace (`/drafting/…`, no `/t/<slug>`), or none. */
  link: string
  /**
   * Two events about the same artefact version (a run's `GenerationCompleted` and the `ArtefactRegenerated` it
   * can come with) are one notification: the key they share, or the envelope id.
   */
  dedupe: string
} & (
  | { kind: 'outline-ready'; subject: LlmSubject; sections: number; expires: string }
  | { kind: 'completed'; subject: LlmSubject; tier: EvidenceTier; gaps: number; failed: number }
  | { kind: 'regenerated'; subject: LlmSubject; tier: EvidenceTier }
  | { kind: 'failed'; subject: LlmSubject; reason: LlmFailureReason }
  | { kind: 'suspended'; subject: LlmSubject; reason: LlmFailureReason }
)

/** The Drafting home: where a notification goes when the event does not carry what its own screen needs. */
export const DRAFTING_HOME = '/drafting'

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v : undefined)
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)
/** An id that is safe in a path: what the services issue (UUIDs, short slugs), never a `/`, `?` or `#`. */
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const id = (v: unknown): string | undefined => (typeof v === 'string' && ID.test(v) ? v : undefined)

const subjectOf = (v: unknown): LlmSubject => (typeof v === 'string' && SUBJECTS.includes(v) ? (v as LlmSubject) : 'unknown')
const reasonOf = (v: unknown): LlmFailureReason => (typeof v === 'string' && REASONS.includes(v) ? (v as LlmFailureReason) : 'unknown')

/** C11, the run's screen: needs both the tender and the run. */
function runLink(p: Json, tab?: 'outline'): string {
  const tender = id(p.tender_id)
  const run = id(p.generation_id)
  if (!tender || !run) return DRAFTING_HOME
  return `/drafting/tenders/${tender}/generations/${run}${tab ? `?tab=${tab}` : ''}`
}

/**
 * Reads one frame. `name` is the frame's `event:` (`llm.OutlineReady`), `data` its `data:` (an Envelope as JSON).
 * Returns nothing for a frame that is not one of the five, is not JSON, comes from another service, or lacks what its
 * type requires (the schemas' `required`): such a frame is never shown, and never throws.
 */
export function parseLlmEvent(name: string, data: string): LlmUpdate | undefined {
  const type = LLM_EVENT_TYPES.find((t) => `llm.${t}` === name)
  if (!type) return undefined
  let envelope: unknown
  try {
    envelope = JSON.parse(data)
  } catch {
    return undefined
  }
  if (!isObject(envelope) || !isObject(envelope.data)) return undefined
  // The envelope names the same type the frame does; a mismatch is not what it says it is.
  if (envelope.type !== undefined && envelope.type !== type) return undefined
  const envelopeId = text(envelope.id)
  const at = text(envelope.time)
  if (!envelopeId || !at) return undefined
  const p = envelope.data
  const base = { id: envelopeId, at }
  const artefact = text(p.artefact_id)
  if (!artefact) return undefined

  switch (type) {
    case 'OutlineReady': {
      const expires = text(p.gate_expires_at)
      if (!expires || typeof p.section_count !== 'number') return undefined
      // The event has no generation_id: C11a cannot be addressed from it, so the link is the Drafting home.
      return { ...base, kind: 'outline-ready', subject: 'document', sections: count(p.section_count), expires, link: DRAFTING_HOME, dedupe: envelopeId }
    }
    case 'GenerationCompleted': {
      const version = text(p.artefact_version_id)
      if (!version) return undefined
      return {
        ...base,
        kind: 'completed',
        subject: subjectOf(p.kind),
        tier: toEvidenceTier(p.evidence_tier),
        gaps: count(p.sections_gap),
        failed: count(p.sections_failed),
        link: runLink(p),
        dedupe: version,
      }
    }
    case 'ArtefactRegenerated': {
      const version = text(p.artefact_version_id)
      if (!version) return undefined
      // C9c needs the section ref, which the event does not carry (`scope` is an opaque string): the Drafting home.
      return { ...base, kind: 'regenerated', subject: 'section_draft', tier: toEvidenceTier(p.evidence_tier), link: DRAFTING_HOME, dedupe: version }
    }
    case 'GenerationFailed':
      if (text(p.reason) === undefined) return undefined
      return { ...base, kind: 'failed', subject: 'document', reason: reasonOf(p.reason), link: runLink(p), dedupe: envelopeId }
    case 'GenerationSuspended':
      if (text(p.reason) === undefined) return undefined
      return { ...base, kind: 'suspended', subject: 'document', reason: reasonOf(p.reason), link: runLink(p), dedupe: envelopeId }
  }
}

/**
 * The list with `update` added at the top: nothing changes for a frame already shown (a redelivery after a
 * reconnect), a `GenerationCompleted` replaces the `ArtefactRegenerated` of the same version (it says more and
 * opens the run), an `ArtefactRegenerated` for a version already shown as completed is dropped; the list keeps
 * the newest `MAX_LLM_UPDATES`.
 */
export function addLlmUpdate(list: readonly LlmUpdate[], update: LlmUpdate): readonly LlmUpdate[] {
  if (list.some((u) => u.id === update.id)) return list
  const same = list.find((u) => u.dedupe === update.dedupe)
  let next: readonly LlmUpdate[] = list
  if (same) {
    if (!(update.kind === 'completed' && same.kind === 'regenerated')) return list
    next = list.filter((u) => u !== same)
  }
  return [update, ...next].slice(0, MAX_LLM_UPDATES)
}
