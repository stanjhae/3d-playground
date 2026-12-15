import { ChevronDown } from 'lucide-react'
import { type ReactNode, useEffect, useId, useState } from 'react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { useGarmentAction } from '../../lib/garment-actions'
import { getGarment } from '../../lib/garments'
import { chromeMutedClass, chromeTextClass, railFrameClass } from '../../lib/studio-chrome'
import { useTouchFirst } from '../../lib/viewport'
import { StarterPicker } from './StarterPicker'

export const FIRST_RUN_HEADING = 'Start with a look'

let toolChosen = false

/** The one coach line of a guest's first run, in words for the garment and the pointer. */
export function firstRunCoach({ garment, touch }: { garment: string; touch: boolean }) {
  const name = garment.toLowerCase()
  // Drawing is named too: guests were told to turn first, and a turn put the
  // camera where a finger could no longer draw (client clip 2, 11 Dec).
  return touch
    ? `Tap a graphic or type a word — it lands on your ${name}. To draw, pick Draw: one finger draws, two fingers turn the ${name}.`
    : `Click a graphic or type a word — it lands on your ${name}. Drag the ${name} to turn it, or pick Draw to draw on it.`
}

/** No stroke, word, graphic or image on the garment yet. */
export function nothingOnGarment({ layers }: { layers: ReadonlyArray<{ kind: string; strokes?: readonly unknown[] }> }) {
  return !layers.some((layer) => layer.kind !== 'paint' || (layer.strokes?.length ?? 0) > 0)
}

/**
 * Whether the studio is a guest's blank first run: signed out, not a saved
 * or remixed design, on Design with nothing on the garment yet.
 */
export function isGuestFirstRun({
  signedIn,
  opened,
  step,
  canPaint,
  blank,
}: {
  signedIn: boolean
  /** A cloud design or a remix is open: not a first run. */
  opened: boolean
  step: string
  canPaint: boolean
  blank: boolean
}) {
  return !signedIn && !opened && step === 'design' && canPaint && blank
}

/**
 * A guest's first minute (beginner audit, 10 Dec, P1-3): the layout
 * starters first, the quickest good-looking result, under one line that says
 * what to do. It opens with Graphics rather than Draw, so a drag on the
 * garment turns it as the line says, instead of drawing.
 */
export function GuestFirstRun() {
  const garmentId = useEditorStore((state) => state.garmentId)
  const touch = useTouchFirst()
  const headingId = useId()

  useEffect(() => {
    const state = useEditorStore.getState()

    // Once a visit: Draw picked by hand later stays picked.
    if (!toolChosen && state.designTool === 'draw') {
      state.setDesignTool({ designTool: 'graphics' })
    }

    toolChosen = true
  }, [])

  return (
    <section aria-labelledby={headingId} data-first-run className={railFrameClass()}>
      <h2 id={headingId} className="font-display text-lg leading-tight text-flv-ink">
        {FIRST_RUN_HEADING}
      </h2>
      <p className="font-body text-sm text-flv-ink">{firstRunCoach({ garment: getGarment({ garmentId }).label, touch })}</p>
      <StarterPicker showHeading={false} />
    </section>
  )
}

export const ADVANCED_SHAPE_LABEL = 'Change the shape (advanced)'

/**
 * Sketch, Pattern and Cut folded away for a beginner (beginner audit, 10
 * Dec, P1-3): the garment step opened on pattern-making words just after the
 * landing said "no pattern-making". One press opens them, as they were.
 */
export function AdvancedShape({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  // Edit sketch or Pattern under the garment (`GarmentActions`): what they open is in here.
  const asked = useGarmentAction((state) => state.pending !== null)
  useEffect(() => {
    if (asked) {
      setOpen(true)
    }
  }, [asked])

  return (
    <div className="flex flex-col gap-3" data-advanced-shape>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cn(railFrameClass(), 'flex-row items-center justify-between text-left', chromeTextClass())}
      >
        <span className="flex flex-col gap-0.5">
          {ADVANCED_SHAPE_LABEL}
          <span className={chromeMutedClass()}>Sketch a new outline, edit the pattern, or change the cut.</span>
        </span>
        <ChevronDown aria-hidden className={cn('size-4 shrink-0 transition-transform', { 'rotate-180': open })} />
      </button>
      {open ? (
        <div id={bodyId} className="flex flex-col gap-3">
          {children}
        </div>
      ) : null}
    </div>
  )
}
