// The words of one LLM update in the bell (LLM spec H1), from the domain's reading of the event. Evidence labels
// use the four-tier vocabulary; "Not graded" is never worded as good news.
import type { LlmUpdate } from '../../domain/rules/llmNotifications'
import { shellDate, type ShellKey } from '../../shared/i18n'

type Text = (key: ShellKey, vars?: Record<string, string | number>) => string

export function llmUpdateText(update: LlmUpdate, text: Text): string {
  const subject = text(`app.llm.subject.${update.subject}`)
  switch (update.kind) {
    case 'outline-ready':
      return update.sections === 1
        ? text('app.llm.outlineReadyOne', { subject, date: shellDate(update.expires) })
        : text('app.llm.outlineReady', { subject, sections: update.sections, date: shellDate(update.expires) })
    case 'completed':
      return text('app.llm.completed', { subject, evidence: text(`app.llm.evidence.${update.tier}`), gaps: update.gaps, failed: update.failed })
    case 'regenerated':
      return text('app.llm.regenerated', { subject, evidence: text(`app.llm.evidence.${update.tier}`) })
    case 'failed':
      return text('app.llm.failed', { subject, reason: text(`app.llm.reason.${update.reason}`) })
    case 'suspended':
      return update.reason === 'quota_exhausted' ? text('app.llm.suspended') : text('app.llm.suspendedOther', { reason: text(`app.llm.reason.${update.reason}`) })
  }
}
