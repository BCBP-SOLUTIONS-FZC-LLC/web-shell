import { describe, expect, it, vi } from 'vitest'
import { watchLlmNotifications } from '../../src/application/use-cases/watchLlmNotifications'
import type { LlmEventSource, LlmFrame } from '../../src/domain/repositories/llmEvents'
import { LLM_EVENT_NAMES } from '../../src/domain/rules/llmNotifications'
import { frames } from '../fixtures/llmEvents'

function fake() {
  const opened: Parameters<LlmEventSource['open']>[0][] = []
  const source: LlmEventSource = { open: (o) => void opened.push(o) }
  return { source, opened, push: (f: LlmFrame) => opened[0]!.onFrame(f) }
}

describe('watchLlmNotifications', () => {
  it('opens the stream for the five events and tells the list, newest first, as frames arrive', () => {
    const { source, opened, push } = fake()
    const onUpdates = vi.fn()
    const signal = new AbortController().signal
    watchLlmNotifications(source, { signal, onUpdates })
    expect(opened).toHaveLength(1)
    expect(opened[0]).toMatchObject({ names: LLM_EVENT_NAMES, signal })
    push({ name: 'llm.GenerationFailed', data: frames.failed() })
    push({ name: 'llm.GenerationSuspended', data: frames.suspended() })
    expect(onUpdates).toHaveBeenCalledTimes(2)
    expect(onUpdates.mock.lastCall![0].map((u: { kind: string }) => u.kind)).toEqual(['suspended', 'failed'])
  })

  it('does not tell again for a repeated frame, and says so for one it cannot read', () => {
    const { source, push } = fake()
    const onUpdates = vi.fn()
    const onIgnored = vi.fn()
    watchLlmNotifications(source, { signal: new AbortController().signal, onUpdates, onIgnored })
    const f = { name: 'llm.GenerationFailed', data: frames.failed() }
    push(f)
    push(f)
    expect(onUpdates).toHaveBeenCalledTimes(1)
    push({ name: 'llm.GenerationFailed', data: '{"broken"' })
    expect(onIgnored).toHaveBeenCalledWith('llm.GenerationFailed')
    expect(onUpdates).toHaveBeenCalledTimes(1)
  })

  it('does not fail without an onIgnored, and passes stream errors on', () => {
    const { source, opened, push } = fake()
    const onError = vi.fn()
    watchLlmNotifications(source, { signal: new AbortController().signal, onUpdates: vi.fn(), onError })
    expect(() => push({ name: 'llm.Nope', data: '' })).not.toThrow()
    const e = new Error('down')
    opened[0]!.onError!(e, true)
    expect(onError).toHaveBeenCalledWith(e, true)
  })

  it('opens without an error handler when none is given', () => {
    const { source, opened } = fake()
    watchLlmNotifications(source, { signal: new AbortController().signal, onUpdates: vi.fn() })
    expect(opened[0]!.onError).toBeUndefined()
  })
})
