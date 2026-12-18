// notification-api's push devices over the SDK's ApiClient (Bearer token; the gateway adds the identity headers).
import { createApiClient } from '@bcbp-solutions-fzc-llc/frontend-sdk/http'
import type { PushDeviceApi, PushSubscriptionInfo } from '../../domain/repositories/pushDevices'

// Created on first use: createApiClient reads the runtime config, which the bootstrap loads first.
let api: ReturnType<typeof createApiClient> | undefined
const client = () => (api ??= createApiClient())

/** The device id of a `201` body (`id`, or `device_id`); anything else is a failed call. */
export function toDeviceId(r: unknown): string {
  const body = (typeof r === 'object' && r !== null ? r : {}) as { id?: unknown; device_id?: unknown }
  const id = body.id ?? body.device_id
  if (typeof id !== 'string' || id === '') throw new Error('notification-api answered without a push device id')
  return id
}

export const pushDeviceApi: PushDeviceApi = {
  async register(s: PushSubscriptionInfo, signal) {
    // The endpoint is the token; the keys are what the service needs to encrypt a push for this browser.
    const res = await client().post<unknown>('/v1/push-devices', {
      body: { platform: 'web', token: s.endpoint, metadata: { keys: s.keys } },
      ...(signal ? { signal } : {}),
    })
    return toDeviceId(res.data)
  },
  async unregister(id, signal) {
    await client().delete<unknown>('/v1/push-devices/:id', { params: { id }, ...(signal ? { signal } : {}) })
  },
}
