// What the bell reads from the Workflow Stream Gateway: the LLM generation events, as raw frames. The shell defines
// this port; infrastructure/stream/llmEvents.ts implements it over the SDK's ticketed event stream.

export interface LlmFrame {
  /** The frame's `event:` name, e.g. `llm.OutlineReady`. */
  name: string
  /** The frame's `data:`: a platform-events Envelope as JSON (parsed by domain/rules/llmNotifications). */
  data: string
}

export interface LlmEventSource {
  /**
   * Opens the stream for `names` and keeps it open (reconnecting, with a fresh ticket) until `signal` aborts, or
   * the gateway refuses the user (401 or 403). Frames the stream missed while it was down are replayed by the
   * gateway; when it cannot, `onResync` is called.
   */
  open(o: {
    names: readonly string[]
    signal: AbortSignal
    onFrame(frame: LlmFrame): void
    onResync?(): void
    /** A connect or ticket failure; `willRetry` is false when the stream ended. */
    onError?(error: unknown, willRetry: boolean): void
  }): void
}
