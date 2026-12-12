import { Link } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'

import { AUTH_REQUIRED, authConfigured } from '../../lib/auth/supabase-client'
import { useSessionStore } from '../../lib/auth/session-store'
import { FLV_COPY } from '../../lib/flv-copy'

const EXIT_CLASS =
  'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full pr-2 pl-1 text-flv-ink hover:bg-flv-soft focus-visible:bg-flv-soft'

function ExitMark() {
  return (
    <>
      <ChevronLeft aria-hidden className="size-5 text-flv-muted" />
      <img src="/brand/flv-mark.svg" alt="" width={41} height={22} className="block h-5.5 w-auto max-sm:hidden" />
    </>
  )
}

/**
 * The studio's one way out (studio mode, 26 Nov). The site header is not
 * shown in the studio, so every pixel goes to designing; this takes the
 * place of its links. Signed in: back to My Studio. Signed out where
 * accounts are needed: Sign in, then back here, so the sketch carries on.
 * Otherwise home. Work is saved as it goes, so leaving loses nothing.
 */
export function StudioExit() {
  const status = useSessionStore((state) => state.status)

  if (status === 'signed-in') {
    const label = `Back to ${FLV_COPY.myStudio}`
    return (
      <Link to="/studio" search={{}} aria-label={label} data-tip={label} className={EXIT_CLASS}>
        <ExitMark />
      </Link>
    )
  }

  if (AUTH_REQUIRED && authConfigured() && status === 'signed-out') {
    // Two controls, plainly apart (visual audit, 6 Dec: "‹ FLV Sign in" read
    // as one): the way back home, then Sign in as a button of its own.
    return (
      <span className="inline-flex shrink-0 items-center gap-2">
        <Link to="/" search={{}} aria-label="Back to home" data-tip="Back to home" className={EXIT_CLASS}>
          <ExitMark />
        </Link>
        <span aria-hidden className="h-5 w-px bg-flv-line" />
        <Link
          to="/sign-in"
          search={{ returnTo: '/create' }}
          className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-flv-line bg-white px-3 font-body text-sm text-flv-ink hover:border-flv-accent hover:text-flv-accent"
        >
          {FLV_COPY.login}
        </Link>
      </span>
    )
  }

  return (
    <Link to="/" search={{}} aria-label="Back to home" data-tip="Back to home" className={EXIT_CLASS}>
      <ExitMark />
    </Link>
  )
}
