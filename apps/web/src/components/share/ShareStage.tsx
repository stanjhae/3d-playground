import { Pause, Play, SkipForward } from 'lucide-react'
import { Suspense, lazy, useEffect, useRef, useState } from 'react'

import { prefersReducedMotion } from '../../lib/prefers-reduced-motion'
import {
  afterStillsPaint,
  detectShare3dMode,
  nextShareView,
  shareViews,
  type Share3dMode,
  type ShareViewPreset,
} from '../../lib/share-3d'
import { cn } from '../../lib/cn'
import { buttonClass, chipClass } from '../ui/Button'

/**
 * The share page's big view: the front still as the poster, then, once the
 * stills have painted, the design in 3D over it (`ShareViewer`, its own
 * chunk). On a touch screen the 3D view waits for the visitor's first touch,
 * key or scroll, so a phone that only looks at the picture never pays for it
 * (beta audit P2-4: 1.2 s of blocked main thread on a mid-range phone).
 * Without WebGL, or if anything in the 3D view fails, the poster
 * stays and the stills below are the page. Reduced motion, Save-Data and
 * small devices get a button instead of loading 3D by themselves.
 *
 * Runway turns the garment slowly round by itself, like a turntable, until
 * it is pressed again, a view is picked or the garment is dragged. Under
 * reduced motion it is "Next view" instead: each press cuts to the next view.
 */

const ShareViewer = lazy(() => import('./ShareViewer'))

/** A phone or tablet: no hover, a finger for a pointer. */
function touchFirst() {
  return window.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false
}

/** What counts as the visitor engaging with the page. */
const ENGAGE_EVENTS = ['pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll'] as const

/** Runs `run` once, on the first touch, key, wheel or scroll anywhere on the page. */
function afterFirstEngagement({ run }: { run: () => void }) {
  const stop = () => {
    for (const type of ENGAGE_EVENTS) {
      window.removeEventListener(type, start, true)
    }
  }
  function start() {
    stop()
    run()
  }

  for (const type of ENGAGE_EVENTS) {
    window.addEventListener(type, start, { capture: true, passive: true })
  }

  return stop
}

/**
 * Must match `SHARE_STAGE_CLASS` in `flp-api/share-page.ts`, so the poster doesn't move on load.
 *
 * A phone's stage is 4:5, the page's width. Wider, a page-wide 16:9 stage
 * was a big, mostly empty box that pushed the garment below the fold of a
 * 1366×768 laptop (collaborator point 8): the stage is 4:3, as tall as the
 * screen leaves under the title and actions and above its view buttons
 * (27rem), centred, so the design and the buttons that turn it are above the
 * fold at every laptop size (beta audit, 6 Dec). Runway scrolls it clear of
 * the site's sticky header (`scroll-mt-24`).
 */
export const SHARE_STAGE_CLASS =
  'relative aspect-[4/5] w-full overflow-hidden rounded-xl border border-flv-line bg-[linear-gradient(180deg,#efefef,#e1e1e0)] sm:mx-auto sm:aspect-[4/3] sm:self-center sm:h-[clamp(18rem,calc(100svh_-_27rem),40rem)] sm:w-auto sm:max-w-full scroll-mt-24'

type StageState = 'poster' | 'ask' | 'loading' | 'ready' | 'failed'

export function ShareStage({
  slug,
  seq,
  poster,
  colourwayId = null,
  colourwayPictured = false,
}: {
  slug: string
  seq: number
  /** The lead picture: the colourway shown when it has one, else on the figure, else the front. */
  poster: string
  /** A colourway after the first, shown in 3D (2 Dec). */
  colourwayId?: string | null
  /** Whether that colourway was published with a picture of its own (published looks); older ones weren't. */
  colourwayPictured?: boolean
}) {
  const [mode, setMode] = useState<Share3dMode | null>(null)
  const [stage, setStage] = useState<StageState>('poster')
  /** The view button that is current; null once the garment was turned by hand or by Runway. */
  const [preset, setPreset] = useState<ShareViewPreset | null>('front')
  /** The view the camera was last sent to. */
  const [seat, setSeat] = useState<ShareViewPreset>('front')
  const [turn, setTurn] = useState(0)
  const [sleeves, setSleeves] = useState(true)
  const [runway, setRunway] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  // Runway only turns while the stage is on screen, so it costs nothing scrolled away.
  const [onScreen, setOnScreen] = useState(true)
  const frame = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const node = frame.current

    if (!runway || !node || typeof IntersectionObserver === 'undefined') {
      return
    }

    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry?.isIntersecting ?? true))
    observer.observe(node)
    return () => observer.disconnect()
  }, [runway])

  const goTo = (view: ShareViewPreset) => {
    setRunway(false)
    setSeat(view)
    setPreset(view)
    setTurn((count) => count + 1)
  }

  useEffect(() => {
    setReducedMotion(prefersReducedMotion())
    const detected = detectShare3dMode()
    setMode(detected)

    if (detected === 'off') {
      return
    }

    if (detected === 'ask') {
      setStage('ask')
      return
    }

    // The 3D chunk waits for the stills, so it never competes with them; on
    // a touch screen it also waits for the visitor to engage.
    let cancelIdle: (() => void) | null = null
    const begin = () => {
      cancelIdle = afterStillsPaint({ run: () => setStage((current) => (current === 'poster' ? 'loading' : current)) })
    }
    const stopWaiting = touchFirst() ? afterFirstEngagement({ run: begin }) : null

    if (!stopWaiting) {
      begin()
    }

    return () => {
      stopWaiting?.()
      cancelIdle?.()
    }
  }, [])

  // A colourway without a picture exists only in 3D: picking one starts the 3D view where it waits for a press.
  useEffect(() => {
    if (colourwayId && !colourwayPictured) {
      setStage((current) => (current === 'ask' ? 'loading' : current))
    }
  }, [colourwayId, colourwayPictured])

  const viewerMounted = stage === 'loading' || stage === 'ready'
  // Where there is no 3D and the colourway has no picture, the stills show only the first: say so.
  const noColourway =
    Boolean(colourwayId) && !colourwayPictured && (mode === 'off' || stage === 'failed' || stage === 'poster')

  return (
    // Wider than a phone the stage is sized to the screen, not the page (see `SHARE_STAGE_CLASS`), so the
    // column is as wide as the stage, centred, and the view buttons line up under it.
    <div className="flex flex-col gap-3 sm:mx-auto sm:w-fit sm:max-w-full">
      <div
        ref={frame}
        className={SHARE_STAGE_CLASS}
        role="group"
        aria-label={stage === 'ready' ? '3D view: drag to turn the garment' : 'Design view'}
        aria-busy={stage === 'loading'}
        data-testid="share-stage"
        data-stage={stage}
        data-runway={runway ? 'on' : 'off'}
      >
        {/* Decorative: the same picture is in the views below, with its words. */}
        <img src={poster} alt="" className="absolute inset-0 h-full w-full object-contain" />
        {viewerMounted ? (
          <div
            className={`absolute inset-0 transition-opacity duration-500 motion-reduce:transition-none ${stage === 'ready' ? 'opacity-100' : 'opacity-0'}`}
          >
            <Suspense fallback={null}>
              <ShareViewer
                slug={slug}
                seq={seq}
                colourwayId={colourwayId}
                preset={seat}
                turn={turn}
                runway={runway && onScreen}
                onReady={({ sleeves: hasSleeves }) => {
                  setSleeves(hasSleeves)
                  setStage('ready')
                }}
                onFail={() => setStage('failed')}
                onUnsupported={() => setStage('poster')}
                onHandTurn={() => {
                  setPreset(null)
                  setRunway(false)
                }}
              />
            </Suspense>
          </div>
        ) : null}
        {stage === 'ask' ? (
          <div className="absolute inset-x-0 bottom-4 flex justify-center">
            <button
              type="button"
              className={buttonClass({ variant: 'secondary' })}
              onClick={() => setStage('loading')}
            >
              Turn in 3D
            </button>
          </div>
        ) : null}
        <p role="status" className="absolute bottom-3 left-3 font-body text-xs text-flv-muted">
          {stage === 'loading'
            ? 'Loading the 3D view…'
            : stage === 'failed'
              ? 'The 3D view isn’t available here. The published views are below.'
              : noColourway
                ? 'Other colourways show in the 3D view, which isn’t available here. The pictures show the first.'
                : ''}
        </p>
      </div>

      {stage === 'ready' ? (
        // One row under the stage, centred, wider than it if it needs to be: two rows pushed it below the fold.
        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-center">
          {/* One scrolling row on a phone, where five chips wrapped to three rows (MVP pass, 8 Dec). */}
          <div
            role="group"
            aria-label="Turn to a view"
            className="-mx-4 flex w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0"
          >
            {shareViews({ sleeves }).map((view) => (
              <button
                key={view.preset}
                type="button"
                aria-pressed={preset === view.preset}
                // House chips (#436): a pick from a small set, chosen in ink.
                className={cn(chipClass({ selected: preset === view.preset }), 'shrink-0')}
                onClick={() => goTo(view.preset)}
              >
                {view.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {reducedMotion ? (
              <button
                type="button"
                className={buttonClass({ variant: 'secondary' })}
                onClick={() => goTo(nextShareView({ current: preset, sleeves }))}
              >
                <SkipForward aria-hidden className="size-4" />
                Next view
              </button>
            ) : (
              <button
                type="button"
                aria-pressed={runway}
                className={buttonClass({ variant: 'secondary' })}
                onClick={() => {
                  if (!runway) {
                    setPreset(null)
                    // The whole stage in view below the header while it turns (beta audit, 6 Dec).
                    frame.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                  }

                  setRunway(!runway)
                }}
              >
                {runway ? <Pause aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
                Runway
              </button>
            )}
            <p className="font-body text-xs text-flv-muted">
              {runway ? 'Turning slowly. Drag or pick a view to stop.' : 'Drag to turn'}
            </p>
          </div>
        </div>
      ) : null}
      {mode === null ? null : <span hidden data-testid="share-3d-mode" data-mode={mode} />}
    </div>
  )
}
