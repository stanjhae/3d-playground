import { ArrowRight, Shuffle } from 'lucide-react'
import { type RefObject, useEffect, useRef, useState } from 'react'

import { useSessionStore } from '../../lib/auth/session-store'
import { getPublicProfile } from '../../lib/flp-api/public-read'
import type { PublicProfile } from '../../lib/flp-api/publication'
import { LANDING_COPY } from '../../lib/landing-copy'
import { CreateLink, type LandingMode } from './LandingLink'
import { SHOWCASE_DESIGNS, SHOWCASE_HANDLE, SHOWCASE_PICTURE, showcaseLinks } from './showcase'

const COPY = LANDING_COPY.showcase

/** The showcase account's designs, asked for once the section nears the screen. */
function useShowcaseProfile({ mode, section }: { mode: LandingMode; section: RefObject<HTMLElement | null> }) {
  const [profile, setProfile] = useState<PublicProfile | null>(null)

  useEffect(() => {
    const element = section.current

    if (mode !== 'live' || !element || typeof IntersectionObserver === 'undefined') return
    let cancelled = false

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        observer.disconnect()
        void getPublicProfile({ handle: SHOWCASE_HANDLE }).then((result) => {
          if (!cancelled && result.ok) setProfile(result.data)
        })
      },
      { rootMargin: '600px 0px' },
    )
    observer.observe(element)
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [mode, section])

  return profile
}

const linkClass =
  'inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 font-body text-sm font-medium text-flv-ink underline-offset-4 hover:underline'

/**
 * "Made in the studio", under the hero (client review, 19 Dec): finished
 * designs, each opening its page, with Remix to start a design from it.
 * Pictures load lazily: the section starts below the first screen.
 */
export function LandingShowcase({ mode }: { mode: LandingMode }) {
  const section = useRef<HTMLElement | null>(null)
  const profile = useShowcaseProfile({ mode, section })
  const signedIn = useSessionStore((state) => state.status === 'signed-in')
  const links = showcaseLinks({ designs: SHOWCASE_DESIGNS, profile, signedIn })

  return (
    <section
      ref={section}
      id="showcase"
      aria-labelledby="showcase-title"
      className="flv-section scroll-mt-24 px-4 py-20 sm:px-8 lg:px-10 lg:py-28"
      data-showcase
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-10">
        <div className="flex max-w-3xl flex-col gap-4">
          <p className="font-body text-xs font-medium tracking-[0.22em] text-flv-accent uppercase">{COPY.eyebrow}</p>
          <h2 id="showcase-title" className="font-display text-4xl leading-[1.02] text-balance text-flv-ink sm:text-5xl">
            {COPY.title}
          </h2>
          <p className="max-w-xl font-body text-lg text-pretty text-flv-muted">{COPY.lead}</p>
        </div>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 lg:grid-cols-3">
          {SHOWCASE_DESIGNS.map((design) => {
            const link = links[design.id]
            const picture = (
              <img
                src={SHOWCASE_PICTURE.src(design.id)}
                alt={design.alt}
                width={SHOWCASE_PICTURE.width}
                height={SHOWCASE_PICTURE.height}
                loading="lazy"
                decoding="async"
                draggable={false}
                className="aspect-[4/5] w-full rounded-2xl border border-flv-line bg-flv-soft object-cover transition-transform duration-300 select-none group-hover:scale-[1.02]"
              />
            )

            return (
              <li key={design.id} className="flv-reveal flex flex-col gap-2" data-showcase-design={design.id} data-published={link ? 'true' : 'false'}>
                {link ? (
                  <a href={link.page} className="group flex flex-col gap-2 overflow-hidden rounded-2xl">
                    {picture}
                    <span className="flex flex-col px-1">
                      <span className="font-display text-lg leading-tight text-flv-ink">{design.title}</span>
                      <span className="font-body text-xs text-flv-muted">{design.garment}</span>
                    </span>
                  </a>
                ) : (
                  <div className="flex flex-col gap-2">
                    {picture}
                    <p className="flex flex-col px-1">
                      <span className="font-display text-lg leading-tight text-flv-ink">{design.title}</span>
                      <span className="font-body text-xs text-flv-muted">{design.garment}</span>
                    </p>
                  </div>
                )}
                {link ? (
                  <a href={link.remix} aria-label={`${COPY.remix}: ${design.title}`} className={linkClass} data-showcase-remix>
                    <Shuffle aria-hidden className="size-4 text-flv-accent" />
                    {COPY.remix}
                  </a>
                ) : (
                  <CreateLink mode={mode} source="showcase" className={linkClass}>
                    {COPY.start}
                    <ArrowRight aria-hidden className="size-4 text-flv-accent" />
                  </CreateLink>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
