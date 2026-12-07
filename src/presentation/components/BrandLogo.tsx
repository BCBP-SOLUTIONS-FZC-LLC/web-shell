// Bundled, so the file is content-hashed under /assets/ and cached immutably.
import logo from '../../shared/ui/assets/images/logo.png'
import wideLogo from '../../shared/ui/assets/images/logo-wide.png'

type BrandLogoProps = {
  className?: string
  size?: number
  /** Lightens against a dark background (the login page); off on a light one. */
  blend?: boolean
}

/** Cube mark used on the login screen. */
export function BrandLogo({ className = '', size = 52, blend = true }: BrandLogoProps) {
  return (
    <img
      src={logo}
      alt="Beyond Code"
      width={size}
      height={size}
      className={`object-contain ${blend ? 'mix-blend-lighten' : ''} ${className}`}
      style={{ width: size, height: size }}
    />
  )
}

/**
 * The wide logo: the mark with "Beyond Code Solutions", its lettering light, so for a dark background (the dark
 * themes' sidebar). Decorative: the brand words beside it carry the name.
 */
export function BrandLogoWide({ className = '' }: { className?: string }) {
  return <img src={wideLogo} alt="" aria-hidden="true" width={828} height={280} className={className} />
}
