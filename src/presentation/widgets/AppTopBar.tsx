import { useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import { useShellText } from '../../shared/i18n'
import { AccountIcon, BellIcon, SettingsIcon, SidebarToggleIcon, SignOutIcon, ThemeIcon } from '../components/Icons'
import type { FrameLink } from './AppSidebar'

/** What the bell's popover needs for Web Push (the use case's shape, so presentation imports no application code). */
export interface PushControl {
  state(): 'unsupported' | 'blocked' | 'off' | 'on'
  enable(): Promise<unknown>
  disable(signal?: AbortSignal): Promise<unknown>
}

export interface AppTopBarProps {
  user?: { name?: string | undefined; email?: string | undefined } | undefined
  /** "My account", when the remote is served. */
  account?: FrameLink | undefined
  /** "Settings" (the workspace's), when mfe-admin is served and the user may open it. */
  settings?: FrameLink | undefined
  onNavigate(to: string): void
  onSignOut(): void
  /** Collapses or expands the sidebar. */
  onToggleSidebar(): void
  /** Unread notifications (notification-api); the bell shows a badge when above 0, nothing while unknown. */
  unread?: number | undefined
  /** The AI updates the gateway delivered (LLM spec H1), newest first, worded and linked by the caller; none draws nothing. */
  updates?: readonly BellUpdate[] | undefined
  /** Web Push opt-in, when the environment has a VAPID key: the popover offers a button to turn it on or off. */
  push?: PushControl | undefined
}

/** One AI update in the bell: its words, and where it opens (`to` for the router, `href` for the link). */
export interface BellUpdate {
  id: string
  text: string
  to: string
  href: string
}

type ThemeMode = 'theme-1' | 'theme-2' | 'theme-3' | 'theme-4' | 'theme-5'
const THEME_MODES: readonly ThemeMode[] = ['theme-1', 'theme-2', 'theme-3', 'theme-4', 'theme-5']

/**
 * The chosen theme mode. Remotes read `html[data-theme]` and know only `light` and `dark`: Theme 1 and Theme 2 are
 * `light` (as is Theme 5, Brass & Pine), Theme 3 (Navy Blue) and Theme 4 (Team Management) are `dark`; Themes 2 to 5 add `html[data-palette]`,
 * which the shell's styles (src/shared/ui/index.css) read. The shell keeps both across reloads (`keepSharedTheme`).
 */
const currentTheme = (): ThemeMode => {
  const { theme, palette } = document.documentElement.dataset
  if (theme === 'dark') return palette === 'theme-4' ? 'theme-4' : 'theme-3'
  return palette === 'theme-2' || palette === 'theme-5' ? palette : 'theme-1'
}

/** Puts the mode on the page, where the shell's chrome and every remote read it. */
function applyTheme(mode: ThemeMode, root: HTMLElement = document.documentElement) {
  root.dataset.theme = mode === 'theme-3' || mode === 'theme-4' ? 'dark' : 'light'
  if (mode !== 'theme-1') root.dataset.palette = mode
  else delete root.dataset.palette
}

/** The avatar's letters: "Ada Lovelace" is "AL"; one word, or an email, gives its first letter. */
function initialsOf(who: string): string {
  const [first = '?', ...rest] = who.trim().split(/\s+/)
  const last = rest.at(-1)
  return (last && !who.includes('@') ? `${first[0]!}${last[0]!}` : first[0]!).toUpperCase()
}

/** A popover card under the bar's right side: no border, a soft shadow. */
const POPOVER = 'absolute end-0 top-full mt-2 rounded-xl bg-[var(--chrome-bg)] shadow-[0_6px_24px_rgba(15,23,42,0.12)]'

const THEME_LABELS = {
  'theme-1': 'app.frame.themeOne',
  'theme-2': 'app.frame.themeTwo',
  'theme-3': 'app.frame.themeThree',
  'theme-4': 'app.frame.themeFour',
  'theme-5': 'app.frame.themeFive',
} as const

const ITEM =
  'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-sm text-[color:var(--chrome-text)] hover:bg-[var(--chrome-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--chrome-accent)]'

/**
 * The bar across the top of the page on a wide screen: the sidebar's menu button, and on the right the
 * notifications bell and the user's avatar, which opens the user's details (name, email), My account, Theme mode,
 * Settings and Sign out. The theme is the page's `data-theme`, which the shell already keeps for every remote.
 */
export function AppTopBar({ user, account, settings, onNavigate, onSignOut, onToggleSidebar, unread, push, updates }: AppTopBarProps) {
  const text = useShellText()
  const menuId = useId()
  const bellId = useId()
  const themeId = useId()
  // Which popover is open: only one at a time.
  const [shown, setShown] = useState<'bell' | 'user' | undefined>(undefined)
  const [theme, setTheme] = useState(currentTheme)
  const [pushState, setPushState] = useState(() => push?.state())
  const [pushBusy, setPushBusy] = useState(false)
  const [pushFailed, setPushFailed] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  // A user the SDK has but whose token carries neither a name nor an email (a profile IAM has not made yet) still gets
  // the menu, labelled by "My account": Sign out and Theme mode must not vanish with the profile.
  const who = user ? (user.name ?? user.email ?? text('app.frame.account')) : undefined

  useEffect(() => {
    if (!shown) return
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setShown(undefined)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShown(undefined)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [shown])

  const chooseTheme = (mode: ThemeMode) => {
    applyTheme(mode)
    setTheme(mode)
  }
  const togglePush = async () => {
    if (!push || pushBusy) return
    setPushBusy(true)
    setPushFailed(false)
    try {
      await (pushState === 'on' ? push.disable() : push.enable())
    } catch {
      setPushFailed(true)
    } finally {
      setPushState(push.state())
      setPushBusy(false)
    }
  }
  const openAccount = (e: MouseEvent<HTMLAnchorElement>, to: string) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    setShown(undefined)
    onNavigate(to)
  }
  if (!who) return null
  const initials = initialsOf(who)
  const open = shown === 'user'

  return (
    <header className="chrome-bar sticky top-0 z-20 mx-[var(--chrome-bar-margin)] hidden h-[var(--chrome-bar-height)] items-center justify-between rounded-b-[length:var(--chrome-bar-radius)] border-b border-[color:var(--chrome-edge)] bg-[var(--chrome-bar-bg)] px-6 font-sans [backdrop-filter:var(--chrome-bar-filter)] [box-shadow:var(--chrome-bar-shadow)] lg:flex!">
      <button
        type="button"
        onClick={onToggleSidebar}
        className="rounded-lg p-2 text-[color:var(--chrome-bar-fg)] hover:bg-[var(--chrome-bar-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--chrome-accent)]"
      >
        <SidebarToggleIcon />
        <span className="sr-only">{text('app.frame.toggleSidebar')}</span>
      </button>
      <div ref={rootRef} className="relative flex items-center gap-2">
        <button
          type="button"
          aria-expanded={shown === 'bell'}
          aria-controls={bellId}
          onClick={() => setShown(shown === 'bell' ? undefined : 'bell')}
          className="relative rounded-full p-2 text-[color:var(--chrome-bar-fg)] hover:bg-[var(--chrome-bar-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--chrome-accent)]"
        >
          <BellIcon />
          <span className="sr-only">{text('app.frame.notifications')}</span>
          {unread ? (
            <>
              <span
                aria-hidden="true"
                className="absolute end-0 top-0 flex min-w-4 items-center justify-center rounded-full bg-[var(--chrome-accent)] px-1 text-[10px] font-bold leading-4 text-white"
              >
                {unread > 99 ? '99+' : unread}
              </span>
              <span className="sr-only">{text('app.frame.unreadNotifications', { count: String(unread) })}</span>
            </>
          ) : null}
        </button>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={menuId}
          aria-label={who}
          onClick={() => setShown(open ? undefined : 'user')}
          className="chrome-avatar flex size-10 items-center justify-center rounded-full bg-[var(--chrome-avatar)] text-sm font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--chrome-accent)]"
        >
          {initials}
        </button>
        {shown === 'bell' ? (
          <div id={bellId} className={`${POPOVER} w-72 p-4 text-sm`}>
            <p className="font-semibold text-[color:var(--chrome-text)]">{text('app.frame.notifications')}</p>
            <p className="mt-1 text-[color:var(--chrome-muted)]">
              {unread ? text('app.frame.unreadNotifications', { count: String(unread) }) : text('app.frame.noNotifications')}
            </p>
            {updates && updates.length > 0 ? (
              <div className="mt-3 border-t border-[color:var(--chrome-edge)] pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--chrome-muted)]">{text('app.llm.title')}</p>
                <ul className="mt-1 max-h-64 overflow-y-auto">
                  {updates.map((u) => (
                    <li key={u.id}>
                      <a href={u.href} onClick={(e) => openAccount(e, u.to)} className={`${ITEM} px-0 py-2 leading-snug`}>
                        {u.text}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {push && pushState && pushState !== 'unsupported' ? (
              <div className="mt-3 border-t border-[color:var(--chrome-edge)] pt-3">
                {pushState === 'blocked' ? (
                  <p className="text-xs text-[color:var(--chrome-muted)]">{text('app.frame.pushBlocked')}</p>
                ) : (
                  <button type="button" disabled={pushBusy} onClick={() => void togglePush()} className={`${ITEM} px-0 font-medium`}>
                    {pushState === 'on' ? text('app.frame.pushOff') : text('app.frame.pushOn')}
                  </button>
                )}
                {pushFailed ? (
                  <p role="alert" className="mt-1 text-xs text-[color:var(--chrome-muted)]">
                    {text('app.frame.pushFailed')}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {open ? (
          <div id={menuId} className={`${POPOVER} w-72 p-2`}>
            <div className="px-3 pb-2 pt-1">
              <p className="truncate text-sm font-semibold text-[color:var(--chrome-text)]">{who}</p>
              {user?.name && user.email ? (
                <p className="truncate text-xs text-[color:var(--chrome-muted)]">{user.email}</p>
              ) : null}
            </div>
            <hr className="my-1 border-[color:var(--chrome-border)]" />
            {account ? (
              <a href={account.href} onClick={(e) => openAccount(e, account.to)} className={ITEM}>
                <AccountIcon className="size-4" />
                {account.label}
              </a>
            ) : null}
            {/* Buttons in a radio group, not a native <select>: WebKit's <select> raises a CSP violation under the
                production CSP (style-src, test/browser/shell.spec.ts). */}
            <div role="radiogroup" aria-labelledby={themeId} className="px-3 py-2">
              <p id={themeId} className="flex items-center gap-3 text-sm text-[color:var(--chrome-text)]">
                <ThemeIcon className="size-4" />
                {text('app.frame.themeMode')}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {THEME_MODES.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={theme === mode}
                    onClick={() => chooseTheme(mode)}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--chrome-accent)] ${
                      theme === mode
                        ? 'border-transparent bg-[var(--chrome-cur-bg)] text-[color:var(--chrome-cur-text)]'
                        : 'border-[color:var(--chrome-border)] text-[color:var(--chrome-muted)] hover:bg-[var(--chrome-hover)]'
                    }`}
                  >
                    {text(THEME_LABELS[mode])}
                  </button>
                ))}
              </div>
            </div>
            {settings ? (
              <a href={settings.href} onClick={(e) => openAccount(e, settings.to)} className={ITEM}>
                <SettingsIcon className="size-4" />
                {settings.label}
              </a>
            ) : null}
            <hr className="my-1 border-[color:var(--chrome-border)]" />
            <button type="button" onClick={onSignOut} className={ITEM}>
              <SignOutIcon className="size-4" />
              {text('common.signOut')}
            </button>
          </div>
        ) : null}
      </div>
    </header>
  )
}
