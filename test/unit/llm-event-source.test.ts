// The Workflow Stream Gateway adapter: POST /v1/stream/tickets for the ticket, the SDK's ticketed stream on
// /api/v1/stream, and the frames and errors handed on.
import { describe, expect, it, vi } from 'vitest'

const post = vi.hoisted(() => vi.fn())
const openEventStream = vi.hoisted(() => vi.fn())
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/http', () => ({ createApiClient: () => ({ post }), openEventStream }))
const { llmEventSource, STREAM_PATH } = await import('../../src/infrastructure/stream/llmEvents')

const options = () => openEventStream.mock.lastCall![0] as import('@bcbp-solutions-fzc-llc/frontend-sdk/http').EventStreamOptions

describe('llmEventSource', () => {
  it('opens the same-origin stream for the names, with the caller\'s signal', () => {
    const signal = new AbortController().signal
    llmEventSource.open({ names: ['llm.OutlineReady'], signal, onFrame: vi.fn() })
    expect(options()).toMatchObject({ url: STREAM_PATH, events: ['llm.OutlineReady'], signal })
    expect(STREAM_PATH).toBe('/api/v1/stream')
  })

  it('mints a ticket through the API client, without a client retry, and reports its lifetime', async () => {
    const signal = new AbortController().signal
    llmEventSource.open({ names: [], signal, onFrame: vi.fn() })
    post.mockResolvedValueOnce({ data: { ticket: 'tk-1', expires_in: 45 } })
    await expect(options().mintTicket()).resolves.toEqual({ ticket: 'tk-1', expiresInSeconds: 45 })
    expect(post).toHaveBeenCalledWith('/v1/stream/tickets', { retry: false, signal })
  })

  it('takes 60 seconds (the gateway\'s ticket lifetime) when the answer does not say', async () => {
    llmEventSource.open({ names: [], signal: new AbortController().signal, onFrame: vi.fn() })
    post.mockResolvedValueOnce({ data: { ticket: 'tk-2' } })
    await expect(options().mintTicket()).resolves.toMatchObject({ expiresInSeconds: 60 })
    post.mockResolvedValueOnce({ data: { ticket: 'tk-3', expires_in: 0 } })
    await expect(options().mintTicket()).resolves.toMatchObject({ expiresInSeconds: 60 })
  })

  it('refuses an answer without a ticket (the stream retries it with backoff)', async () => {
    llmEventSource.open({ names: [], signal: new AbortController().signal, onFrame: vi.fn() })
    for (const data of [{}, { ticket: '' }, { ticket: 7 }]) {
      post.mockResolvedValueOnce({ data })
      await expect(options().mintTicket()).rejects.toThrow('without a ticket')
    }
  })

  it('hands on a frame as its name and data, a resync and an error', () => {
    const onFrame = vi.fn()
    const onResync = vi.fn()
    const onError = vi.fn()
    llmEventSource.open({ names: [], signal: new AbortController().signal, onFrame, onResync, onError })
    options().onMessage({ type: 'llm.GenerationFailed', data: '{}', id: '9' })
    expect(onFrame).toHaveBeenCalledWith({ name: 'llm.GenerationFailed', data: '{}' })
    options().onResync!()
    expect(onResync).toHaveBeenCalled()
    const e = new Error('x')
    options().onError!(e, false)
    expect(onError).toHaveBeenCalledWith(e, false)
  })

  it('opens without a resync or error handler when none is given', () => {
    llmEventSource.open({ names: [], signal: new AbortController().signal, onFrame: vi.fn() })
    expect(options().onResync).toBeUndefined()
    expect(options().onError).toBeUndefined()
  })
})
