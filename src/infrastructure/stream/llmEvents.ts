// The Workflow Stream Gateway over the SDK's ticketed event stream: POST /api/v1/stream/tickets (an ordinary call
// through the API client, so the gateway authenticates it), then GET /api/v1/stream?ticket=… as an EventSource.
// The SDK reconnects with backoff and a fresh ticket, passes `last_event_id`, and never logs the ticket.
import { createApiClient, openEventStream } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import type { LlmEventSource } from '../../domain/repositories/llmEvents'

/** The same-origin path of the stream (the gateway routes it; its ticket is its only credential). */
export const STREAM_PATH = '/api/v1/stream'

interface TicketResponse {
  ticket?: unknown
  expires_in?: unknown
}

// Created on first use: createApiClient reads the runtime config, which the bootstrap loads first.
let api: ReturnType<typeof createApiClient> | undefined
const client = () => (api ??= createApiClient())

export const llmEventSource: LlmEventSource = {
  open(o) {
    openEventStream({
      url: STREAM_PATH,
      events: o.names,
      signal: o.signal,
      mintTicket: async () => {
        // The stream retries on its own schedule (backoff, a 429's Retry-After), so the client does not.
        const res = await client().post<TicketResponse>('/v1/stream/tickets', { retry: false, signal: o.signal })
        const { ticket, expires_in } = res.data
        if (typeof ticket !== 'string' || ticket === '') throw new Error('the stream gateway answered without a ticket')
        return { ticket, expiresInSeconds: typeof expires_in === 'number' && expires_in > 0 ? expires_in : 60 }
      },
      onMessage: (m) => o.onFrame({ name: m.type, data: m.data }),
      ...(o.onResync ? { onResync: o.onResync } : {}),
      ...(o.onError ? { onError: o.onError } : {}),
    })
  },
}
