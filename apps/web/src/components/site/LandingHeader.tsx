import type { ReactNode } from 'react'

import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { authConfigured } from '../../lib/auth/supabase-client'
import { cn } from '../../lib/cn'
import { useActiveSection } from '../../lib/use-active-section'

import { FLV_COPY } from '../../lib/flv-copy'
import { LANDING_COPY, LANDING_NAV } from '../../lib/landing-copy'
import { CreateCta, type LandingMode } from '../landing/LandingLink'
import { MENU_LINK_CLASS, SiteMenu } from './SiteMenu'

/** The landing's sections, in page order: every link has a section to land on. */
export const LANDING_LINKS = LANDING_NAV
const SECTION_IDS = LANDING_LINKS.map((link) => link.href.slice(1))

export { MENU_LINK_CLASS }

/** The FLV mark and name; `home` is the element that wraps it (a link). */
export function BrandMark() {
  return (
    <>
      {/* Drawn by scripts/build-brand.mjs: 112 × 60 units, shown 28 px tall. */}
      {/* The letters are the link's text, so the picture itself is decorative. */}
      <img src="/brand/flv-mark.svg" alt="" width={52} height={28} className="block h-7 w-auto shrink-0" />
      <span className="sr-only">{FLV_COPY.brandMark}</span>
      <span className="hidden font-display text-[0.65rem] leading-[1.1] tracking-normal uppercase sm:block">
        Fashion
        <br />
        Leader Vote
      </span>
    </>
  )
}

/** Where Sign up goes: the email sign-up (a one-time code; the account is made on first sign-in). */
export const SIGN_UP_HREF = '/sign-in?returnTo=%2Fstudio'

/**
 * Sign up, as prominent as Start creating beside it (client review, 19 Dec:
 * more email sign-ups). Filled ink rather than a second red button, so the
 * two read as equals. Not shown when signed in, nor where sign-in isn't set up.
 */
export function SignUpButton({ mode, className }: { mode: LandingMode; className?: string }) {
  const signedIn = useSessionStore((state) => state.status === 'signed-in')

  if (!authConfigured() || (mode === 'live' && signedIn)) {
    return null
  }

  return (
    <a
      href={SIGN_UP_HREF}
      data-cta="sign-up"
      className={cn(
        'inline-flex min-h-11 items-center justify-center rounded-full border border-flv-ink bg-flv-ink px-4 font-body text-sm font-medium text-flv-paper transition-[filter,transform] duration-150 select-none hover:brightness-125 active:translate-y-px sm:px-5',
        className,
      )}
      onClick={() => void track({ name: 'sign_in_prompted', properties: { source: 'landing-sign-up' } })}
    >
      {LANDING_COPY.header.signUp}
    </a>
  )
}

/**
 * The landing's sticky header, in this order: the page's sections (FAQ
 * last), Sign in as a plain link beside FAQ, then Sign up and Start
 * creating as two buttons of equal weight (client review, 19 Dec). `home`
 * is the brand link and `account` the Sign in / My Studio link
 * (`menuAccount` its phone-menu version); the app passes router links, the
 * prerender plain ones. On a phone the sections and Sign in are in the
 * menu; Sign up and Start creating stay in the bar.
 */
export function LandingHeader({
  mode,
  home,
  account,
  menuAccount,
}: {
  mode: LandingMode
  home: ReactNode
  account: ReactNode
  menuAccount: ReactNode
}) {
  const active = useActiveSection({ ids: SECTION_IDS })

  return (
    <header className="flv-landing-header fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-flv-ink sm:gap-3 sm:px-6 sm:pt-4 sm:pb-4">
      {home}
      {/* From tablet width up, so the section in view is underlined there too. */}
      <nav aria-label="Site" className="hidden items-center gap-4 font-body text-sm md:flex lg:gap-7">
        {LANDING_LINKS.map((link) => (
          <a
            key={link.href}
            href={link.href}
            // The section in view is marked, so the reader knows where they are.
            aria-current={active === link.href.slice(1) ? 'location' : undefined}
            className={cn('inline-flex min-h-11 items-center border-b-2 px-1', {
              'border-flv-accent text-flv-ink': active === link.href.slice(1),
              'border-transparent text-flv-muted hover:border-flv-accent hover:text-flv-ink': active !== link.href.slice(1),
            })}
          >
            {link.label}
          </a>
        ))}
        {account}
      </nav>
      <div className="flex items-center gap-1.5 sm:gap-3">
        <SignUpButton mode={mode} />
        <CreateCta mode={mode} source="header" size="md" className="max-[379px]:px-4 max-[379px]:[&>svg]:hidden">
          {LANDING_COPY.hero.cta}
        </CreateCta>
        <SiteMenu>
          {LANDING_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              aria-current={active === link.href.slice(1) ? 'location' : undefined}
              className={cn(MENU_LINK_CLASS, {
                'font-medium text-flv-accent underline decoration-flv-accent decoration-2 underline-offset-4': active === link.href.slice(1),
              })}
            >
              {link.label}
            </a>
          ))}
          {menuAccount}
        </SiteMenu>
      </div>
    </header>
  )
}
