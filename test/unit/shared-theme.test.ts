import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepSharedTheme } from '../../src/infrastructure/storage/sharedTheme'

const store = new Map<string, unknown>()
vi.mock('@bcbp-solutions-fzc-llc/frontend-sdk/storage', () => ({
  storage: () => ({
    get: (k: string) => store.get(k),
    set: (k: string, v: unknown) => void store.set(k, v),
    remove: (k: string) => void store.delete(k),
  }),
}))

const root = document.documentElement

describe('keepSharedTheme', () => {
  let stop: () => void = () => {}
  beforeEach(() => {
    store.clear()
    delete root.dataset.theme
    delete root.dataset.palette
  })
  afterEach(() => stop())

  it('puts the saved theme and palette on the page before a remote mounts', () => {
    store.set('theme', 'light')
    store.set('palette', 'theme-2')
    stop = keepSharedTheme()
    expect(root.dataset.theme).toBe('light')
    expect(root.dataset.palette).toBe('theme-2')
  })

  it('saves a theme and palette set after start-up, and restores them on the next page load', async () => {
    stop = keepSharedTheme()
    root.dataset.theme = 'dark'
    root.dataset.palette = 'theme-3'
    await vi.waitFor(() => expect(store.get('palette')).toBe('theme-3'))
    expect(store.get('theme')).toBe('dark')
    delete root.dataset.theme // a reload
    delete root.dataset.palette
    stop()
    stop = keepSharedTheme()
    expect(root.dataset.theme).toBe('dark')
    expect(root.dataset.palette).toBe('theme-3')
  })

  it('forgets the palette when the user goes back to Theme 1', async () => {
    store.set('theme', 'light')
    store.set('palette', 'theme-2')
    stop = keepSharedTheme()
    delete root.dataset.palette
    await vi.waitFor(() => expect(store.has('palette')).toBe(false))
  })

  it('treats a plain dark page (the removed Dark theme, or a remote that sets it) as Theme 3', () => {
    store.set('theme', 'dark')
    stop = keepSharedTheme()
    expect(root.dataset.palette).toBe('theme-3')
  })

  it('stops saving once stopped', async () => {
    stop = keepSharedTheme()
    stop()
    root.dataset.theme = 'light'
    await new Promise((r) => setTimeout(r, 20))
    expect(store.has('theme')).toBe(false)
  })
})
