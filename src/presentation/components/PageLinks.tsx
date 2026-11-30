import { useShellText } from '../../shared/i18n'
import { HELP_LINK, LEGAL_LINKS, published } from '../../shared/constants/links'

/** "Trouble logging in?", when its URL is set. */
export function HelpLink({ className }: { className: string }) {
  const text = useShellText()
  const [help] = published([HELP_LINK])
  if (!help) return null
  return (
    <a href={help.href} className={className} target="_blank" rel="noopener noreferrer">
      {text(help.label)}
    </a>
  )
}

/** "New to BCBP Solutions? Start a free trial", at the bottom of the sign-in section, when the sign-up URL is set. */
export function SignupLink({ href, onOpen, className }: { href: string | undefined; onOpen: () => void; className: string }) {
  const text = useShellText()
  if (!href) return null
  return (
    <p className="mt-6 text-center text-sm text-gray-600">
      {text('login.signup.prompt')}{' '}
      {/* A real link (new-tab and copy still work); a plain click swaps the panel instead of leaving the page. */}
      <a
        href={href}
        className={className}
        onClick={(e) => {
          if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
          e.preventDefault()
          onOpen()
        }}
      >
        {text('login.signup.link')}
      </a>
    </p>
  )
}

/**
 * The sign-up page in place of the sign-in form (the sign-up app, framed): "Back to login" returns. The frame is
 * sandboxed with only what the page needs (scripts, its own origin for its cookie, forms, popups for its legal
 * links, and top navigation on a click so its "Go to sign in" leaves the frame).
 */
export function SignupPanel({ href, onBack }: { href: string; onBack: () => void }) {
  const text = useShellText()
  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <iframe
        src={href}
        title={text('login.signup.frame')}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-top-navigation-by-user-activation"
        referrerPolicy="strict-origin"
        className="w-full flex-1 border-0"
      />
      {/* The way back sits where the sign-in form's links do: under the section, as the sign-up page's own footer. */}
      <p className="m-0 px-8 pb-6 pt-2 text-center text-sm text-gray-600">
        {text('login.signup.haveAccount')}{' '}
        <button type="button" onClick={onBack} className="cursor-pointer border-0 bg-transparent p-0 text-sm font-medium text-[#6d5efc] hover:underline">
          {text('login.signup.back')}
        </button>
      </p>
    </div>
  )
}

/** The legal footer: only links that have a URL; nothing at all when none has. */
export function LegalFooter({
  className,
  linkClassName,
  separator,
}: {
  className: string
  linkClassName: string
  separator?: string
}) {
  const text = useShellText()
  const links = published(LEGAL_LINKS)
  if (links.length === 0) return null
  return (
    <footer className={className}>
      {links.map((l, i) => (
        <span key={l.label} className="contents">
          {separator && i > 0 ? (
            <span className={separator} aria-hidden>
              |
            </span>
          ) : null}
          <a href={l.href} className={linkClassName} target="_blank" rel="noopener noreferrer">
            {text(l.label)}
          </a>
        </span>
      ))}
    </footer>
  )
}

/** "Forgot your password?" as a button: it needs the typed email to find the workspace's realm. */
export function ForgotPasswordButton({
  onClick,
  disabled,
  className,
}: {
  onClick?: (() => void) | undefined
  disabled: boolean
  className: string
}) {
  const text = useShellText()
  if (!onClick) return null
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`cursor-pointer border-0 bg-transparent p-0 disabled:cursor-not-allowed disabled:opacity-70 ${className}`}
    >
      {text('login.forgotPassword')}
    </button>
  )
}
