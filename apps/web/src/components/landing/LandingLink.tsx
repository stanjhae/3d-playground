import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'

import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { cn } from '../../lib/cn'
import type { LandingCtaSource } from '../../lib/landing-analytics'
import { handOffLandingDesign } from '../../lib/landing-demo-store'
import { buttonClass } from '../ui/Button'
import { LANDING_DEMO } from '../../lib/studio-flags'

export type LandingMode = 'static' | 'live'

/**
 * Start creating, everywhere on the landing: the garment tiles, signed in
 * or not; sign-in waits until save or publish. Where the hero demo is on, a
 * guest's sketch opens in the studio instead. In the prerendered page it is
 * a plain link, so it works before scripts.
 */
export function CreateCta({
  mode,
  source,
  children,
  className,
  size = 'lg',
}: {
  mode: LandingMode
  /** Which Start creating this is (`landing_cta_clicked`). */
  source: LandingCtaSource
  children: ReactNode
  className?: string
  size?: 'md' | 'lg'
}) {
  const classes = cn(
    buttonClass({ size }),
    'flv-cta-sheen group relative overflow-hidden',
    className,
  )

  return (
    <CreateLink mode={mode} source={source} className={classes} data-cta="create">
      <span>{children}</span>
      <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
    </CreateLink>
  )
}

/**
 * The unstyled Start creating link, so every landing entry (hero, final
 * call, footer) lands in the same place: the garment tiles, with no
 * sign-up asked.
 */
export function CreateLink({
  mode,
  source,
  className,
  children,
  'data-cta': dataCta,
}: {
  mode: LandingMode
  source: LandingCtaSource
  className?: string
  children: ReactNode
  'data-cta'?: string
}) {
  const signedIn = useSessionStore((state) => state.status === 'signed-in')
  const onClick = () => {
    void track({ name: 'landing_cta_clicked', properties: { source } })
    // The hero sketch comes along, where the demo is on.
    if (LANDING_DEMO) handOffLandingDesign()
  }

  // The hero sketch (where the demo is on) is drawn on a tee: a guest's
  // opens in the studio at once. Otherwise everyone starts on the garment
  // tiles, signed in or not (beta audit, 22 Dec: a guest landed on a tee in
  // Draw, past Garment, Colour & fabric and Patterns).
  if (!signedIn && LANDING_DEMO) {
    if (mode === 'static') {
      return (
        <a href="/create?step=design" className={className} data-cta={dataCta}>
          {children}
        </a>
      )
    }

    return (
      <Link
        to="/create"
        search={{ step: 'design' }}
        viewTransition
        className={className}
        data-cta={dataCta}
        onClick={onClick}
      >
        {children}
      </Link>
    )
  }

  if (mode === 'static') {
    return (
      <a href="/studio?new=true" className={className} data-cta={dataCta}>
        {children}
      </a>
    )
  }

  return (
    <Link
      to="/studio"
      // Start creating opens Create (a new design), not the saved-designs library.
      search={{ new: true }}
      viewTransition
      className={className}
      data-cta={dataCta}
      onClick={onClick}
    >
      {children}
    </Link>
  )
}

/** A link to another page of the site: a router link live, a plain one static. */
export function SiteLink({
  mode,
  to,
  className,
  children,
}: {
  mode: LandingMode
  to: '/privacy' | '/terms'
  className?: string
  children: ReactNode
}) {
  return mode === 'static' ? (
    <a href={to} className={className}>
      {children}
    </a>
  ) : (
    <Link to={to} className={className}>
      {children}
    </Link>
  )
}
