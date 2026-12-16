import { useEffect, type RefObject } from 'react'
import { useShellText } from '../../shared/i18n'

// A link a remote dresses as a button (`bg-aura-primary`, daisyUI's `.btn`) counts too.
const BUTTONS = ':is(button, [role="button"], a.bg-aura-primary, a.btn):not([data-btn])'
/** Things that look like buttons but are not actions: tabs, menu entries, toggles (aria-pressed/selected/current). */
const NOT_ACTIONS = '[role=tab],[role=menuitem],[role=option],[role=switch],[role=checkbox],[aria-pressed],[aria-selected],[aria-current]'
const INTENTS = ['danger', 'success', 'warning', 'info', 'neutral'] as const

/**
 * Gives every button of every remote one height (`data-btn`) and, when it is an action, an intent, so the shell's CSS (`data-intent`, src/shared/ui/index.css) colours
 * them by what they do: Delete red, Approve green, Retry amber, View blue, Filters white, any other action the theme's
 * accent. The first word of the label (or aria-label) picks it from the catalogue's lists (`app.intents.*`, comma-
 * separated). Left alone: a button a remote gave its own `data-intent`, icon-only buttons, a label without letters
 * (page numbers), a toggle or tab, and a card (a button holding blocks).
 */
export function useButtonIntents(root: RefObject<HTMLElement | null>): void {
  const text = useShellText()
  const lists = INTENTS.map((i) => text(`app.intents.${i}`)).join('|')
  useEffect(() => {
    const el = root.current
    if (!el) return
    const byWord = new Map<string, string>()
    lists.split('|').forEach((list, n) => {
      for (const w of list.split(',')) byWord.set(w.trim().toLowerCase(), INTENTS[n]!)
    })
    const mark = () => {
      for (const c of el.querySelectorAll(BUTTONS)) {
        // A card (a button holding blocks) is not a button to size or colour.
        if (c.querySelector('div,p,h1,h2,h3,h4')) continue
        // Every button gets the one height (`data-btn`); only an action gets a colour.
        c.setAttribute('data-btn', '')
        const label = (c.getAttribute('aria-label') ?? c.textContent).trim()
        if (c.hasAttribute('data-intent') || !/\p{L}/u.test(label) || c.matches(NOT_ACTIONS)) continue
        const first = label.replace(/^[^\p{L}]+/u, '').split(/[\s→]/)[0]!.toLowerCase()
        c.setAttribute('data-intent', byWord.get(first) ?? 'primary')
      }
    }
    mark()
    const observer = new MutationObserver(mark)
    observer.observe(el, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [root, lists])
}
