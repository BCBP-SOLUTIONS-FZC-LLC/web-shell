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
export function SignupLink({ href, className }: { href: string | undefined; className: string }) {
  const text = useShellText()
  if (!href) return null
  return (
    <p className="mt-6 text-center text-sm text-gray-600">
      {text('login.signup.prompt')}{' '}
      <a href={href} className={className}>
        {text('login.signup.link')}
      </a>
    </p>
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
