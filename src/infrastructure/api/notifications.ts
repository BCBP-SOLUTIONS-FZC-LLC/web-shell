// notification-api over the SDK's ApiClient: the bell's unread count (GET /api/v1/notifications/unread-count).
// The SDK sends the Bearer token; the gateway adds the identity headers, so none is set here.
import { createApiClient } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import type { UnreadCountSource } from '../../domain/repositories/notifications'

export interface UnreadCountResponse {
  count?: number
  unread_count?: number
}

/** The body's count: `count` or `unread_count`, a whole number of 0 or more; anything else is a failed call. */
export function toUnreadCount(r: unknown): number {
  const body = (typeof r === 'object' && r !== null ? r : {}) as UnreadCountResponse
  const n = body.count ?? body.unread_count
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new Error('notification-api answered without an unread count')
  return Math.floor(n)
}

// Created on first use: createApiClient reads the runtime config, which the bootstrap loads first.
let api: ReturnType<typeof createApiClient> | undefined
const client = () => (api ??= createApiClient())

export const unreadCountSource: UnreadCountSource = {
  async unreadCount(signal) {
    // One request per poll: the poll spaces its own attempts, so the client does not retry.
    const res = await client().get<unknown>('/v1/notifications/unread-count', { retry: false, ...(signal ? { signal } : {}) })
    return toUnreadCount(res.data)
  },
}
