// Infrastructure: one theme for the whole page. Every remote draws with `html[data-theme]` (`light` or `dark`),
// and the shell's own palettes (Theme 2, Theme 3) add `html[data-palette]`. The shell keeps both: it puts the
// saved theme on the page before a remote mounts, and saves whatever the user or a remote sets afterwards, in the
// SDK's storage() for the shell (scoped to the signed-in workspace, cleared on sign-out). A reload, or a remote
// opened next, so keeps the chosen theme instead of showing the default. Remotes keep setting `data-theme` as
// they do today.
import { storage } from '@bcbp-solutions-fzc-llc/frontend-sdk/storage'

const THEME_KEY = 'theme'
const PALETTE_KEY = 'palette'

/** The palette each `data-theme` goes with: a plain `dark` (no palette) is Theme 3, the only dark theme. */
const PALETTE_FOR_DARK = 'theme-3'

/**
 * Applies the saved theme, then saves every change to `data-theme` and `data-palette` until the returned
 * function runs. Call it once the user is signed in (storage is empty before that).
 */
export function keepSharedTheme(root: HTMLElement = document.documentElement): () => void {
  const store = () => storage('shell')
  const savedTheme = store().get<string>(THEME_KEY)
  const savedPalette = store().get<string>(PALETTE_KEY)
  if (savedTheme && root.dataset.theme !== savedTheme) root.dataset.theme = savedTheme
  if (savedPalette && root.dataset.palette !== savedPalette) root.dataset.palette = savedPalette
  // Dark has no theme of its own: a dark page without a palette is Theme 3.
  if (root.dataset.theme === 'dark' && !root.dataset.palette) root.dataset.palette = PALETTE_FOR_DARK
  const save = () => {
    const theme = root.dataset.theme
    if (theme && theme !== store().get<string>(THEME_KEY)) store().set(THEME_KEY, theme)
    const palette = root.dataset.palette
    if (palette !== store().get<string>(PALETTE_KEY)) {
      if (palette) store().set(PALETTE_KEY, palette)
      else store().remove(PALETTE_KEY)
    }
  }
  const observer = new MutationObserver(save)
  observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] })
  save()
  return () => observer.disconnect()
}
