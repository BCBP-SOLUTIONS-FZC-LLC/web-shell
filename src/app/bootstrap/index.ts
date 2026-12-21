// Module Federation needs an async boundary before shared modules are used (SDK design doc §C2).
// Identity and runtime config are fatal: without them the page shows a static message. That page
// cannot use the SDK (it is shown when the SDK itself may have failed to load, and nothing shared may
// be imported before the async boundary), so it reads the default catalogue directly.
import en from '../../shared/i18n/en.json'

/**
 * Draws the static message. It reports nothing itself: a start-up failure is reported through the SDK's logger by `bootstrap()`
 * (an essential error) wherever there is an identity, and the shell never writes to the console (every log, metric and trace goes
 * through the SDK; eslint.config.js forbids the rest).
 */
export function showUnavailable(): void {
  const box = document.createElement('div')
  box.setAttribute('role', 'alert')
  box.className =
    'flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#030d1b] px-6 text-center font-sans text-white/80'
  const text = document.createElement('p')
  text.textContent = en['app.unavailable']
  const retry = document.createElement('button')
  retry.type = 'button'
  retry.textContent = en['common.tryAgain']
  retry.className =
    'cursor-pointer rounded-lg border border-white/30 bg-transparent px-4 py-2 text-sm font-semibold text-white'
  retry.addEventListener('click', () => window.location.reload())
  box.append(text, retry)
  document.getElementById('app')?.replaceChildren(box)
}

export const started: Promise<void> = import('./bootstrap').then((m) => m.bootstrap()).catch(showUnavailable)
