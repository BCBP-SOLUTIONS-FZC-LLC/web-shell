// Infrastructure: the push device id notification-api gave this browser, in the SDK's storage() for the shell
// (implements PushDeviceStore). The SDK clears it on sign-out, so the shell removes the device first.
import { storage } from '@bcbp-solutions-fzc-llc/frontend-sdk/storage'
import type { PushDeviceStore } from '../../domain/repositories/pushDevices'

const KEY = 'pushDeviceId'

export const pushDeviceStorage: PushDeviceStore = {
  get: () => {
    const id = storage('shell').get<string>(KEY)
    return typeof id === 'string' && id !== '' ? id : undefined
  },
  set: (id) => storage('shell').set(KEY, id),
  clear: () => storage('shell').remove(KEY),
}
