// The bell's LLM updates (LLM spec H1): opens the gateway stream for the five generation events and keeps the list
// of what they said, newest first, without repeats. The shell shows what the gateway delivers for this user (the
// gateway routes by each event's `recipients`: the user, or a department of theirs), it does not filter again.
import type { LlmEventSource } from '../../domain/repositories/llmEvents'
import { LLM_EVENT_NAMES, addLlmUpdate, parseLlmEvent, type LlmUpdate } from '../../domain/rules/llmNotifications'

export interface WatchOptions {
  signal: AbortSignal
  /** Called with the whole list each time it changes. */
  onUpdates(updates: readonly LlmUpdate[]): void
  /** A frame that was dropped because it is not what it says it is (once per frame; never its content). */
  onIgnored?(name: string): void
  onError?(error: unknown, willRetry: boolean): void
}

/** Starts watching; it ends when `signal` aborts. */
export function watchLlmNotifications(source: LlmEventSource, o: WatchOptions): void {
  let list: readonly LlmUpdate[] = []
  source.open({
    names: LLM_EVENT_NAMES,
    signal: o.signal,
    onFrame: (frame) => {
      const update = parseLlmEvent(frame.name, frame.data)
      if (!update) return o.onIgnored?.(frame.name)
      const next = addLlmUpdate(list, update)
      if (next === list) return
      list = next
      o.onUpdates(list)
    },
    // Missed frames cannot be replayed: the list is what this page saw, and stays.
    ...(o.onError ? { onError: o.onError } : {}),
  })
}
