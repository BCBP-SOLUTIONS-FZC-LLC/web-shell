import { useEffect, type RefObject } from 'react'
import { useShellText } from '../../shared/i18n'

const TABLES = 'table, [role="table"], [role="grid"]'
const CONTROLS = ':is(button, a):not([data-intent])'

/**
 * Marks the destructive buttons of every remote's tables, so the shell's CSS (`data-intent='danger'`, src/shared/ui/
 * index.css) draws them red without each remote doing it. A control counts when the first word of its label (or
 * aria-label) is one of `app.dangerActions` (the catalogue's comma-separated words: Delete, Reject, Remove, Revoke), so "Delete
 * invoice" does too. A control a remote has given its own `data-intent` is left alone.
 */
export function useTableIntents(root: RefObject<HTMLElement | null>): void {
  const text = useShellText()
  const words = text('app.dangerActions')
  useEffect(() => {
    const el = root.current
    if (!el) return
    const danger = new Set(words.split(',').map((w) => w.trim().toLowerCase()))
    const mark = () => {
      for (const c of el.querySelectorAll(CONTROLS)) {
        if (!c.closest(TABLES)) continue
        const label = (c.getAttribute('aria-label') ?? c.textContent).trim().toLowerCase()
        if (danger.has(label.split(/\s+/)[0] ?? '')) c.setAttribute('data-intent', 'danger')
      }
    }
    mark()
    const observer = new MutationObserver(mark)
    observer.observe(el, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [root, words])
}
