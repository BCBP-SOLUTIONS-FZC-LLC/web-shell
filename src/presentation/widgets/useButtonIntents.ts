import { useEffect, type RefObject } from 'react'
import { useShellText } from '../../shared/i18n'

// A link a remote dresses as a button (`bg-aura-primary`, daisyUI's `.btn`) counts too.
const BUTTONS = ':is(button, [role="button"], a.bg-aura-primary, a.btn)'
/** Things that look like buttons but are not actions: tabs, menu entries, toggles (aria-pressed/selected/current). */
const NOT_ACTIONS = '[role=tab],[role=menuitem],[role=option],[role=switch],[role=checkbox],[aria-pressed],[aria-selected],[aria-current]'
const INTENTS = ['danger', 'success', 'warning', 'info', 'neutral'] as const

/**
 * Gives every button of every remote one height (`data-btn`) and, when it is an action, an intent, so the shell's CSS (`data-intent`, src/shared/ui/index.css) colours
 * them by what they do: Delete red, Approve green, Retry amber, View blue, Filters white, any other action the theme's
 * accent. The first word of the label (or aria-label) picks it from the catalogue's lists (`app.intents.*`, comma-
 * separated; another language adds its own lists to the catalogue). Left alone: a button a remote gave its own
 * `data-intent`, icon-only buttons, a label without letters (page numbers), a toggle or tab, and a card (a button
 * holding blocks).
 *
 * Work is batched to one pass per animation frame and runs only when a change touches a button (a streamed paragraph
 * does not). A button whose label changes is judged again; an intent the hook set itself is replaced or removed, one
 * the remote set is never touched.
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
    /** The intent this hook last wrote on a button (null: none), to tell it from one the remote wrote. */
    const applied = new WeakMap<Element, string | null>()
    const intentOf = (c: Element): string | null => {
      const label = (c.getAttribute('aria-label') ?? c.textContent).trim()
      if (!/\p{L}/u.test(label) || c.matches(NOT_ACTIONS)) return null
      const first = label.replace(/^[^\p{L}]+/u, '').split(/[\s→]/)[0]!.toLowerCase()
      return byWord.get(first) ?? 'primary'
    }
    const mark = () => {
      for (const c of el.querySelectorAll(BUTTONS)) {
        // A card (a button holding blocks) is not a button to size or colour.
        if (c.querySelector('div,p,h1,h2,h3,h4')) continue
        // Every button gets the one height (`data-btn`); only an action gets a colour.
        c.setAttribute('data-btn', '')
        const own = c.getAttribute('data-intent')
        if (own !== null && own !== applied.get(c)) continue
        const next = intentOf(c)
        if (next === null) c.removeAttribute('data-intent')
        else if (own !== next) c.setAttribute('data-intent', next)
        applied.set(c, next)
      }
    }
    const touchesButton = (n: Node): boolean => {
      const e = n instanceof Element ? n : n.parentElement
      return !!e && (e.closest(BUTTONS) !== null || e.querySelector(BUTTONS) !== null)
    }
    let frame = 0
    const schedule = (records: MutationRecord[]) => {
      if (frame || !records.some((r) => touchesButton(r.target) || [...r.addedNodes].some(touchesButton))) return
      frame = requestAnimationFrame(() => {
        frame = 0
        mark()
      })
    }
    mark()
    const observer = new MutationObserver(schedule)
    observer.observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label', 'aria-pressed', 'aria-selected', 'aria-current', 'role'],
    })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [root, lists])
}
