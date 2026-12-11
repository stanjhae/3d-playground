import { useEffect, useId, useRef, useState } from 'react'

import { useEditorStore } from '../../lib/editor-store'
import { isLivePublication } from '../../lib/flp-api/contract'
import { publicationStatusFor, usePublicationStatus } from '../../lib/publication-status'
import { sleevePanels } from '../../lib/garments'
import {
  HINT_ANCHOR_ATTRIBUTE,
  HINT_KEEP_CLEAR_SELECTOR,
  type HintBox,
  type HintSide,
  allHintsHidden,
  hintPosition,
  hintBoxesOverlap as overlapsBox,
  hintsDoneBy,
  nextHint,
  placeHint,
  HINTS_RESET_EVENT,
  STUDIO_HINTS,
  type StudioHintId,
  readDismissedHints,
  writeDismissedHints,
} from '../../lib/studio-hints'
import { chromeKickerClass, chromeMutedClass, chromeTextClass, railFrameClass } from '../../lib/studio-chrome'
import { cn } from '../../lib/cn'
import { useTouchFirst } from '../../lib/viewport'

function hintStorage() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function boxOf({ element }: { element: Element }): HintBox {
  const rect = element.getBoundingClientRect()
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

/** The part of `box` not hidden by a scrolling or clipping ancestor. */
function visiblePart({ element, box }: { element: Element; box: HintBox }) {
  let { left, top } = box
  let right = box.left + box.width
  let bottom = box.top + box.height

  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent)

    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
      const clip = parent.getBoundingClientRect()
      left = Math.max(left, clip.left)
      top = Math.max(top, clip.top)
      right = Math.min(right, clip.right)
      bottom = Math.min(bottom, clip.bottom)
    }
  }

  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

/**
 * The shown part of the control a hint is about; null when none shows. When
 * several are marked (the panels, and on a phone the switch that opens them),
 * the last one shown is the control itself.
 */
function findAnchor({ id }: { id: string }) {
  for (const element of [...document.querySelectorAll(`[${HINT_ANCHOR_ATTRIBUTE}~="${id}"]`)].reverse()) {
    const full = boxOf({ element })

    if (full.width > 0 && full.height > 0) {
      const box = visiblePart({ element, box: full })

      if (box.width > 0 && box.height > 0) {
        return box
      }
    }
  }

  return null
}

function onScreen({ box, viewport }: { box: HintBox; viewport: { width: number; height: number } }) {
  return box.top < viewport.height && box.top + box.height > 0 && box.left < viewport.width && box.left + box.width > 0
}

/** Why the hint is where it is; only the first two are looked at again. */
type Decision = {
  id: string
  viewport: string
  reason: 'no-anchor' | 'off-screen' | 'placed' | 'no-room'
  side: HintSide | null
}

/**
 * One short hint at a time, next to the control it is about (P3), with that
 * control outlined. Where the card would cover the work, the step buttons or
 * the control itself, it stays in the tools rail and the outline still shows
 * which control it means. Dismissed hints stay dismissed in this browser.
 */
/** Below the studio's lg breakpoint hints dock in the tools, never float. */
const DOCKED_BELOW_WIDTH = 1024

/**
 * Hints that aren't true for a guest: nothing saves to an account until
 * they sign in, and publishing starts with signing in.
 */
const NOT_FOR_GUESTS = ['saving', 'publishing']

export function StudioHint({
  guest = false,
  only,
}: {
  guest?: boolean
  /** Just this hint (a guest's first run shows the Draw hint alone). */
  only?: StudioHintId
} = {}) {
  const step = useEditorStore((state) => state.createStep)
  const [stored, setDismissed] = useState(() => readDismissedHints({ storage: hintStorage() }))
  const others = only ? STUDIO_HINTS.filter((each) => each.id !== only).map((each) => each.id) : []
  const dismissed = [...stored, ...(guest ? NOT_FOR_GUESTS : []), ...others]
  const touch = useTouchFirst()

  // "Show hints again" (command palette) while the studio is open.
  useEffect(() => {
    const reset = () => setDismissed([])
    window.addEventListener(HINTS_RESET_EVENT, reset)
    return () => window.removeEventListener(HINTS_RESET_EVENT, reset)
  }, [])
  // A hint whose lesson the design already shows is skipped, not just dismissed by hand.
  // Published (by link or in Vote): "Private until you publish" no longer holds.
  const designId = useEditorStore((state) => state.cloud?.designId ?? null)
  const published = usePublicationStatus((state) => {
    const status = publicationStatusFor({ current: state.current, designId })
    return status.status === 'known' && isLivePublication({ status: status.publication?.status })
  })
  const learnt = useEditorStore((state) => hintsDoneBy({ layers: state.document.layers, published }).join(' '))
  const sleeves = useEditorStore((state) => sleevePanels({ garmentId: state.garmentId }).length > 0)
  // A hint about one tool waits until that tool is open.
  const tool = useEditorStore((state) => state.designTool)
  const hint = nextHint({ step, dismissed: learnt ? [...dismissed, ...learnt.split(' ')] : dismissed, sleeves, tool, touch })
  // On a phone the docked card is one line until opened (beta audit: it took half the tool sheet).
  const [expanded, setExpanded] = useState(false)
  const textId = useId()
  const card = useRef<HTMLElement>(null)
  const ring = useRef<HTMLDivElement>(null)
  const decision = useRef<Decision | null>(null)
  const [side, setSide] = useState<HintSide | null>(null)
  const hintId = hint?.id ?? null

  useEffect(() => {
    if (!hintId) {
      return
    }

    // Measured only when something moves, never every frame: the studio
    // stays idle while nothing changes (render-idle.spec).
    let frame = 0
    const schedule = () => {
      if (!frame) {
        frame = window.requestAnimationFrame(tick)
      }
    }
    const tick = () => {
      frame = 0
      const element = card.current

      if (!element) {
        return
      }

      const viewport = { width: document.documentElement.clientWidth, height: window.innerHeight }
      const viewportKey = `${viewport.width}x${viewport.height}`
      const anchor = findAnchor({ id: hintId })
      const visible = anchor !== null && onScreen({ box: anchor, viewport })
      const keepClear = () =>
        [...document.querySelectorAll(HINT_KEEP_CLEAR_SELECTOR)]
          .filter((each) => !element.contains(each))
          .map((each) => boxOf({ element: each }))
          .filter((box) => box.width > 0 && box.height > 0)
      const last = decision.current
      // A floating card that something has since appeared under goes back to the rail.
      const nowCovering =
        last?.side && anchor
          ? (() => {
              const placed = hintPosition({
                side: last.side,
                anchor,
                card: { width: element.offsetWidth, height: element.offsetHeight },
                viewport,
              })
              const box = { left: placed.left, top: placed.top, width: element.offsetWidth, height: element.offsetHeight }
              return keepClear().some((other) => overlapsBox(box, other))
            })()
          : false
      const stale =
        nowCovering ||
        !last ||
        last.id !== hintId ||
        last.viewport !== viewportKey ||
        (last.reason === 'no-anchor' && anchor !== null) ||
        (last.reason === 'off-screen' && visible) ||
        (last.side !== null && anchor === null)

      if (stale) {
        // The floating card is a fixed width; in the rail it is taller only
        // when the rail is narrower, so allow a little for that.
        const size = {
          width: Math.min(288, viewport.width - 32),
          height: element.offsetHeight + 24,
        }
        // On a phone the card stays in the tools: floating, it sat over the
        // garment, the little room there is (tester feedback).
        const placed =
          anchor && visible && viewport.width >= DOCKED_BELOW_WIDTH
            ? placeHint({
                anchor,
                card: size,
                viewport,
                keepClear: keepClear(),
              })
            : null
        decision.current = {
          id: hintId,
          viewport: viewportKey,
          reason: !anchor ? 'no-anchor' : !visible ? 'off-screen' : placed ? 'placed' : 'no-room',
          side: placed?.side ?? null,
        }
        setSide(placed?.side ?? null)
      }

      if (ring.current) {
        ring.current.style.display = anchor ? 'block' : 'none'

        if (anchor) {
          ring.current.style.transform = `translate(${anchor.left - 4}px, ${anchor.top - 4}px)`
          ring.current.style.width = `${anchor.width + 8}px`
          ring.current.style.height = `${anchor.height + 8}px`
        }
      }

      const floating = decision.current?.side

      if (floating && anchor) {
        const placed = hintPosition({
          side: floating,
          anchor,
          card: { width: element.offsetWidth, height: element.offsetHeight },
          viewport,
        })
        element.style.transform = `translate(${placed.left}px, ${placed.top}px)`
        element.style.setProperty('--hint-arrow', `${placed.arrow}px`)
      } else {
        element.style.removeProperty('transform')
      }
    }

    tick()
    window.addEventListener('scroll', schedule, { capture: true, passive: true })
    window.addEventListener('resize', schedule)
    // Text, fonts and the card itself change size without a DOM change; the
    // controls around them then move. Watch the sizes that move them.
    const resized = new ResizeObserver(schedule)
    resized.observe(document.documentElement)
    const watched = new Set<Element>()
    const watchSizes = () => {
      for (const element of [
        card.current,
        ...document.querySelectorAll(`[${HINT_ANCHOR_ATTRIBUTE}~="${hintId}"], ${HINT_KEEP_CLEAR_SELECTOR}`),
      ]) {
        if (element && !watched.has(element)) {
          watched.add(element)
          resized.observe(element)
        }
      }
    }
    watchSizes()
    // Controls come and go, and move, as the studio changes. The card's and
    // ring's own position writes are `style`, which is not watched.
    const changed = new MutationObserver(() => {
      watchSizes()
      schedule()
    })
    changed.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'hidden', HINT_ANCHOR_ATTRIBUTE],
    })

    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule, { capture: true })
      window.removeEventListener('resize', schedule)
      resized.disconnect()
      changed.disconnect()
    }
  }, [hintId])

  if (!hint) {
    return null
  }

  function update(next: string[]) {
    decision.current = null
    setExpanded(false)
    setDismissed(next)
    writeDismissedHints({ storage: hintStorage(), dismissed: next })
  }

  // Only what was dismissed by hand is kept: a guest who signs in still gets the account's hints.
  const gotIt = () => update([...stored, hint.id])

  return (
    <>
      <aside
        ref={card}
        aria-label="Hint"
        data-hint-for={hint.id}
        data-hint-side={side ?? 'rail'}
        className={
          side
            ? // The rail frame, at a card's width.
              'flv-panel fixed top-0 left-0 z-40 flex w-[min(18rem,calc(100vw-2rem))] flex-col gap-3 p-3 shadow-[0_12px_32px_rgb(0_0_0/0.16)]'
            : cn(railFrameClass(), 'max-sm:gap-1 max-sm:py-1.5')
        }
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            gotIt()
          }
        }}
      >
        {side ? (
          <span
            aria-hidden
            className={cn(
              'absolute size-3 rotate-45 border-flv-line bg-white',
              side === 'below' && '-top-[7px] left-[calc(var(--hint-arrow)-6px)] border-t border-l',
              side === 'above' && '-bottom-[7px] left-[calc(var(--hint-arrow)-6px)] border-r border-b',
              side === 'right' && 'top-[calc(var(--hint-arrow)-6px)] -left-[7px] border-b border-l',
              side === 'left' && 'top-[calc(var(--hint-arrow)-6px)] -right-[7px] border-t border-r',
            )}
          />
        ) : null}
        {/* Below sm: the title, More and Got it on one line; More shows the rest. */}
        <div className="flex items-center gap-3">
          <p className={cn(chromeKickerClass(), 'min-w-0 flex-1 max-sm:truncate')}>{hint.title}</p>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={textId}
            className={cn('min-h-9 pointer-coarse:min-h-11 shrink-0 text-flv-muted underline-offset-2 hover:underline sm:hidden', chromeTextClass())}
            onClick={() => setExpanded((open) => !open)}
          >
            {expanded ? 'Less' : 'More'}
          </button>
          <button
            type="button"
            className={cn('min-h-9 pointer-coarse:min-h-11 shrink-0 text-flv-ink underline-offset-2 hover:underline sm:hidden', chromeTextClass())}
            onClick={gotIt}
          >
            Got it
          </button>
        </div>
        <div id={textId} className={cn('flex flex-col gap-3', !expanded && 'max-sm:hidden')}>
          <p className={chromeMutedClass()}>{hint.text}</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={cn('min-h-9 pointer-coarse:min-h-11 text-flv-ink underline-offset-2 hover:underline max-sm:hidden', chromeTextClass())}
              onClick={gotIt}
            >
              Got it
            </button>
            <button
              type="button"
              className={cn('min-h-9 pointer-coarse:min-h-11 text-flv-muted underline-offset-2 hover:underline', chromeTextClass())}
              onClick={() => update(allHintsHidden())}
            >
              Hide all hints
            </button>
          </div>
        </div>
      </aside>
      <div
        ref={ring}
        aria-hidden
        data-hint-ring
        className="pointer-events-none fixed top-0 left-0 z-30 hidden rounded-[calc(var(--radius-flv)+4px)] border-2 border-dashed border-flv-accent/60 shadow-[0_0_0_4px_rgb(224_20_31/0.08)]"
      />
    </>
  )
}
