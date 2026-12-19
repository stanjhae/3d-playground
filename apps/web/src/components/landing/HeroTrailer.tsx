import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import { LANDING_COPY } from '../../lib/landing-copy'
import { prefersReducedMotion } from '../../lib/prefers-reduced-motion'
import type { LandingMode } from './LandingLink'
import CUT from './trailer-cut.json' with { type: 'json' }

const COPY = LANDING_COPY.trailer

/**
 * The hero's trailer (client review, 19 Dec): the real studio, recorded by
 * `e2e/demo-recording.spec.ts` and cut by `scripts/bake-landing-clip.mjs`
 * to a few seconds a step. AV1 first, H.264 for browsers without it. The
 * poster is its first frame and the page's largest image.
 */
export const HERO_TRAILER = {
  width: CUT.width,
  height: CUT.height,
  av1: '/landing/trailer-av1.mp4',
  /** AV1 main profile, 8-bit, level 3.0: what the bake writes at 720 × 900, 30 fps. */
  av1Type: 'video/mp4; codecs="av01.0.04M.08"',
  h264: '/landing/trailer-h264.mp4',
  poster: {
    widths: [480, 720] as const,
    src: (width: number) => `/landing/trailer-poster-${width}.webp`,
    // Matches the frame's widths below: up to 22rem on a phone, 30rem beside the copy.
    sizes: '(min-width: 1024px) 30rem, min(92vw, 22rem)',
  },
} as const

export function trailerPosterSrcSet() {
  return HERO_TRAILER.poster.widths.map((width) => `${HERO_TRAILER.poster.src(width)} ${width}w`).join(', ')
}

export type TrailerCut = { id: string; seconds: number; start: number }

/** The cuts with their start times, in seconds from the top of the trailer. */
export function trailerCuts(): TrailerCut[] {
  let start = 0
  return CUT.cuts.map((cut) => {
    const timed = { ...cut, start }
    start += cut.seconds
    return timed
  })
}

export const TRAILER_SECONDS = CUT.cuts.reduce((sum, cut) => sum + cut.seconds, 0)

/** The cut showing at `time` (a looping video's `currentTime`). */
export function cutAt({ time, cuts = trailerCuts() }: { time: number; cuts?: TrailerCut[] }) {
  const index = cuts.findLastIndex((cut) => time >= cut.start)
  return Math.max(0, index)
}

/**
 * When the video's bytes may be asked for: after the page has loaded and
 * gone idle, so they never compete with the poster or the app's code, and
 * only near the screen.
 */
function afterLoadAndIdle(run: () => void) {
  let cancelled = false
  let idle = 0

  const schedule = () => {
    if (cancelled) return
    const request = window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 200))
    idle = request(() => !cancelled && run(), { timeout: 2_000 } as IdleRequestOptions) as number
  }

  if (document.readyState === 'complete') {
    schedule()
  } else {
    window.addEventListener('load', schedule, { once: true })
  }

  return () => {
    cancelled = true
    window.removeEventListener('load', schedule)
    window.cancelIdleCallback?.(idle)
  }
}

/** The frame: 4:5, up to 22rem on a phone and 30rem (or what the screen's height allows) on a laptop. */
/**
 * The encoding to fetch: AV1 where the browser says it can play it, else
 * H.264, which every browser plays. Set as the video's `src` (one request),
 * not as source elements, so nothing is chosen before `load`.
 */
export function trailerSource({ canPlay }: { canPlay: (type: string) => CanPlayTypeResult }) {
  return canPlay(HERO_TRAILER.av1Type) === '' ? HERO_TRAILER.h264 : HERO_TRAILER.av1
}

export const TRAILER_FRAME_CLASS =
  'relative mx-auto aspect-[4/5] w-full max-w-[22rem] overflow-hidden rounded-[2rem] border border-flv-line bg-flv-soft shadow-xl lg:max-w-[min(30rem,calc((100svh-8rem)*0.8))]'

/**
 * Muted, inline and looping. It plays by itself only where the visitor
 * hasn't asked for reduced motion; there it waits on its poster for Play.
 * Pause is always on screen (WCAG 2.2.2) and holds until Play. Out of view
 * it rests. Prerendered, it is the poster and the first caption.
 */
export function HeroTrailer({ mode }: { mode: LandingMode }) {
  const video = useRef<HTMLVideoElement | null>(null)
  const frame = useRef<HTMLDivElement | null>(null)
  const [load, setLoad] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [shown, setShown] = useState(false)
  const [cut, setCut] = useState(0)
  const held = useRef(false)
  const visible = useRef(true)
  const [reduced] = useState(() => mode === 'live' && prefersReducedMotion())
  const cuts = trailerCuts()

  // The bytes: once the page is loaded and idle, unless motion is reduced (then on Play).
  useEffect(() => {
    if (mode !== 'live' || reduced) return
    return afterLoadAndIdle(() => setLoad(true))
  }, [mode, reduced])

  // Plays in view, rests out of it; Pause holds it.
  useEffect(() => {
    const element = frame.current

    if (!element || typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(([entry]) => {
      visible.current = Boolean(entry?.isIntersecting)
      const player = video.current

      if (!player || !load) return

      if (visible.current && !held.current && !reduced) {
        void player.play().catch(() => undefined)
      } else if (!visible.current) {
        player.pause()
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [load, reduced])

  // The bytes go in once `load` is set (AV1 where it plays, else H.264): start it if it may play.
  useEffect(() => {
    const player = video.current

    if (!load || !player) return
    player.src = trailerSource({ canPlay: (type) => player.canPlayType(type) })

    if (!held.current && visible.current) {
      void player.play().catch(() => undefined)
    }
  }, [load])

  // The caption follows the picture, frame by frame while it plays.
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const tick = () => {
      const player = video.current
      if (player) setCut(cutAt({ time: player.currentTime, cuts }))
      raf = window.requestAnimationFrame(tick)
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the cuts are fixed
  }, [playing])

  function toggle() {
    const player = video.current

    if (!player) return

    if (player.paused) {
      held.current = false
      if (!load) {
        setLoad(true)
        return
      }
      void player.play().catch(() => undefined)
    } else {
      held.current = true
      player.pause()
    }
  }

  const caption = COPY.captions[cuts[cut]?.id ?? ''] ?? ''

  return (
    <figure className="flex flex-col gap-3" data-hero-trailer>
      <div ref={frame} className={TRAILER_FRAME_CLASS}>
        <img
          src={HERO_TRAILER.poster.src(720)}
          srcSet={trailerPosterSrcSet()}
          sizes={HERO_TRAILER.poster.sizes}
          width={HERO_TRAILER.width}
          height={HERO_TRAILER.height}
          // Described once, by the figure's caption.
          alt=""
          fetchPriority="high"
          decoding="async"
          draggable={false}
          className="absolute inset-0 size-full object-cover select-none"
          data-trailer-poster
        />
        {mode === 'live' ? (
          <video
            ref={video}
            // A pixel inside the poster, whose first frame it is: at the same
            // size it could measure a hair larger, and the page's largest
            // paint would be the video's start, seconds later (LCP).
            className={cn('absolute inset-x-0 top-px h-[calc(100%-1px)] w-full object-cover transition-opacity duration-300', { 'opacity-0': !shown })}
            width={HERO_TRAILER.width}
            height={HERO_TRAILER.height}
            muted
            loop
            playsInline
            disablePictureInPicture
            preload="none"
            aria-hidden
            onPlaying={() => {
              setShown(true)
              setPlaying(true)
            }}
            onPause={() => setPlaying(false)}
            data-trailer-video
          />
        ) : null}
        {/* The step on screen: words over the picture, and where it is in the whole. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 flex flex-col gap-2 p-3">
          <div className="flex gap-1">
            {cuts.map((item, index) => (
              <span
                key={item.id}
                className={cn('h-1 flex-1 rounded-full transition-colors duration-200', {
                  'bg-flv-accent': index <= cut,
                  'bg-flv-ink/20': index > cut,
                })}
              />
            ))}
          </div>
        </div>
        <p
          aria-hidden
          className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-7.5rem)] rounded-full bg-flv-ink/85 px-3.5 py-2 font-display text-sm leading-tight text-flv-paper shadow-md backdrop-blur-sm sm:text-base"
          data-trailer-caption
        >
          {caption}
        </p>
        {mode === 'live' ? (
          <button
            type="button"
            onClick={toggle}
            className="absolute right-3 bottom-3 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-flv-line bg-flv-paper/90 px-4 font-body text-sm font-medium text-flv-ink shadow-md backdrop-blur-sm hover:border-flv-ink"
            data-trailer-toggle
          >
            {playing ? <Pause aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
            {playing ? COPY.pause : COPY.play}
          </button>
        ) : null}
      </div>
      <figcaption className="sr-only">{COPY.label}</figcaption>
    </figure>
  )
}
