// The sign-up page's URL for the sign-in page's "Start a free trial" link: the runtime flag `signup.url`
// (each environment mounts its own runtime.json; nothing is compiled in). Anything that is not a safe URL
// hides the link rather than rendering a dead or dangerous one.
import { getFlag } from '@bcbp-solutions-fzc-llc/frontend-sdk/flags'

export const SIGNUP_URL_FLAG = 'signup.url'

/** https, or http on localhost for the dev servers; no credentials in the URL. */
export function safeSignupUrl(raw: string): string | undefined {
  try {
    const u = new URL(raw)
    const local = u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
    return (u.protocol === 'https:' || local) && u.username === '' && u.password === '' ? u.href : undefined
  } catch {
    return undefined
  }
}

/** Read at call time: the flag provider is set during the bootstrap, after this module loads. */
export function signupUrlFromFlags(): string | undefined {
  return safeSignupUrl(getFlag(SIGNUP_URL_FLAG, ''))
}
