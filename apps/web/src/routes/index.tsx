import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react'

import { HeroStage } from '../components/landing/HeroStage'
import { LANDING_DEMO } from '../components/landing/landing-flags'
import { LandingFooter } from '../components/landing/LandingFooter'
import { LandingBody, LandingHeroSection } from '../components/landing/LandingSections'
import { track, trackAssumption } from '../lib/assumption-events'
import { watchLandingDemo } from '../lib/landing-analytics'
import { landingDemoDocument, useLandingDemoStore } from '../lib/landing-demo-store'
import { scrollToSection } from '../lib/prefers-reduced-motion'
import { releaseStaticShell, STATIC_LANDING_ID } from '../lib/static-shell'

/** Dev only: the poster's photo bench (scripts/bake-landing-poster.mjs). */
const PosterBench = import.meta.env.DEV ? lazy(() => import('../components/landing/PosterBench')) : () => null

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>) => {
    const design = typeof search.design === 'string' && search.design.length > 0 ? search.design : undefined

    return design ? { design } : {}
  },
  beforeLoad: ({ search }) => {
    if (search.design) {
      throw redirect({ to: '/create', search: { design: search.design } })
    }
  },
  component: LandingPage,
})

/**
 * The landing (docs/claims-audit.md). The same sections are prerendered at
 * build time (src/prerender/landing.tsx); this live version takes over once
 * it has mounted, with the poster already in place, so nothing jumps.
 */
function LandingPage() {
  // Read before the layout effect removes it: the prerendered page already
  // played the entrance, so the live one doesn't play it again.
  const [hadStatic] = useState(() => Boolean(window.document.getElementById(STATIC_LANDING_ID)))
  const router = useRouter()

  useLayoutEffect(() => {
    // Over the prerendered page the live one has the same layout, so the
    // reader's place is kept as it is. Without it (dev, a client-side visit)
    // a #section link is honoured once the sections exist.
    const readerAt = window.scrollY

    if (releaseStaticShell()) {
      // The router sends the page to the top once this first render settles.
      // On a slow connection the reader has often scrolled the prerendered
      // page by then, and was thrown back to the top (found on beta, 18 Nov).
      // Put them back where they were, after the router's reset.
      if (readerAt > 0) {
        const stop = router.subscribe('onRendered', () => {
          stop()
          window.clearTimeout(giveUp)
          window.scrollTo({ top: readerAt, behavior: 'instant' })
        })
        const giveUp = window.setTimeout(stop, 5000)
      }

      return
    }

    const target = window.location.hash ? window.document.getElementById(window.location.hash.slice(1)) : null
    target?.scrollIntoView({ block: 'start' })
  }, [router])

  useEffect(() => {
    void trackAssumption({ name: 'viewed_demo' })
  }, [])

  // What visitors do with the demo tee (`landing_demo_used`, docs/analytics.md), where it's on.
  useEffect(() => {
    if (!LANDING_DEMO) return
    return watchLandingDemo({ store: useLandingDemoStore, track: (event) => void track(event), base: landingDemoDocument })
  }, [])

  // In-page links glide to their section (header, hero, footer, menu).
  useEffect(() => {
    function onClick(event: MouseEvent) {
      const link = (event.target as Element | null)?.closest?.('a[href^="#"]')
      const id = link?.getAttribute('href')?.slice(1)

      if (!id || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) {
        return
      }

      if (scrollToSection({ id })) {
        event.preventDefault()
        window.history.replaceState(window.history.state, '', `#${id}`)
      }
    }

    window.document.addEventListener('click', onClick)
    return () => window.document.removeEventListener('click', onClick)
  }, [])

  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('poster')) {
    return (
      <Suspense fallback={null}>
        <PosterBench />
      </Suspense>
    )
  }

  return (
    <div className="flv min-h-dvh">
      <LandingHeroSection mode="live" stage={LANDING_DEMO ? <HeroStage /> : undefined} intro={!hadStatic} />
      <LandingBody mode="live" />
      <LandingFooter mode="live" />
    </div>
  )
}
