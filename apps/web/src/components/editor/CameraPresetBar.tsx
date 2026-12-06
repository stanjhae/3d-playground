import { useLayoutEffect, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import {
  useEditorStore,
  type CameraPreset,
} from '../../lib/editor-store'
import { showsPaintPane } from '../../lib/create-steps'
import { sleevePanels } from '../../lib/garments'
import { HOUSE_COPY } from '../../lib/house-copy'
import { chromeTextClass } from '../../lib/studio-chrome'
import { RadioGroup } from '../ui/RadioGroup'
import { ColourwaySwitch } from './ColourwaysPanel'

/**
 * The camera bar's views for a garment. Sleeve views come only with sleeve
 * panels, named like the garment's own tabs (render `left` is the wearer's
 * right, see `garments.ts`): a gown has no sleeves to turn to (2 Dec audit).
 */
export function cameraBarPresets({ garmentId }: { garmentId?: string | null }): { id: CameraPreset; label: string }[] {
  return [
    { id: 'front', label: HOUSE_COPY.angleFront },
    { id: 'threeQuarter', label: HOUSE_COPY.angleThreeQuarter },
    { id: 'back', label: HOUSE_COPY.angleBack },
    ...sleevePanels({ garmentId }).map((panel) => ({ id: panel.id as CameraPreset, label: panel.label })),
    { id: 'orbit', label: HOUSE_COPY.angleOrbit },
  ]
}

export const ORBIT_DRAW_NOTE = 'Orbit turns the garment. Pick a view, such as Front, to draw on it.'

/** Phone labels: one row fits a 320 px screen. The full name stays the accessible one. */
const COMPACT_LABELS: Record<string, string> = {
  [HOUSE_COPY.wearerRight]: 'R sleeve',
  [HOUSE_COPY.wearerLeft]: 'L sleeve',
}

export function CameraPresetBar({
  compact = false,
}: {
  /** Phones: one row that never wraps over the garment, with short sleeve labels. */
  compact?: boolean
} = {}) {
  const cameraPreset = useEditorStore((state) => state.cameraPreset)
  const garmentId = useEditorStore((state) => state.garmentId)
  const setCameraPreset = useEditorStore((state) => state.setCameraPreset)
  const bar = useRef<HTMLDivElement | null>(null)
  // Too narrow for one line of the full names (the 3D pane beside the flat
  // sides, about 240 px at 1366): the short names, in two even rows, rather
  // than a lone view wrapped under the rest.
  const [tight, setTight] = useState(false)
  const short = compact || tight
  const presets = cameraBarPresets({ garmentId })
  // The one line's width with the full names, measured while they show.
  const full = useRef(0)

  useLayoutEffect(() => {
    const room = bar.current?.parentElement
    const nav = bar.current?.querySelector('nav')

    if (compact || !room || !nav || typeof ResizeObserver === 'undefined') {
      return
    }

    const check = () => {
      if (!nav.dataset.short) {
        full.current = nav.scrollWidth
      }

      setTight(room.clientWidth < full.current)
    }
    const observer = new ResizeObserver(check)
    observer.observe(room)
    check()
    return () => observer.disconnect()
  }, [compact, garmentId])
  // With Draw on, Orbit turns the garment instead of drawing on it: say so,
  // and how to draw on it again (third outside test pass).
  const orbitTurnsInstead = useEditorStore(
    (state) =>
      state.cameraPreset === 'orbit' &&
      state.designTool === 'draw' &&
      !state.rotateView &&
      showsPaintPane({ step: state.createStep }),
  )

  return (
    // Laid over the stage: the garment is framed clear of it (`useStageFit`).
    <div ref={bar} data-stage-overlay className="relative flex max-w-full flex-col gap-1.5">
      {/* The design's colourways, when it has any, on a phone: at lg they are in the studio bar. */}
      {compact ? <ColourwaySwitch /> : null}
      {orbitTurnsInstead ? (
        // Above the bar, out of the layout and the pointer's way.
        <p
          data-orbit-note
          className="pointer-events-none absolute inset-x-0 bottom-full mb-1 text-center font-body text-xs text-flv-ink"
        >
          <span className="rounded-md bg-flv-paper/92 px-2 py-1">{ORBIT_DRAW_NOTE}</span>
        </p>
      ) : null}
      <RadioGroup
        as="nav"
        aria-label="Camera"
        data-short={short ? '' : undefined}
        className={cn('max-w-full rounded-xl border border-flv-line bg-flv-paper/92 py-2 whitespace-nowrap', {
          'flex justify-center gap-x-3 px-3': !compact && !tight,
          'grid justify-items-center gap-x-3 px-3': tight,
          // A phone: one line that scrolls sideways at its narrowest.
          'flex gap-x-2.5 overflow-x-auto px-2.5': compact,
        })}
        style={tight ? { gridTemplateColumns: `repeat(${Math.ceil(presets.length / 2)}, auto)` } : undefined}
      >
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            role="radio"
            aria-label={preset.label}
            aria-checked={cameraPreset === preset.id}
            onClick={() => {
              setCameraPreset({ cameraPreset: preset.id })
            }}
            className={cn(tight ? 'min-h-9' : 'min-h-11', chromeTextClass(), {
              'text-flv-accent': cameraPreset === preset.id,
              'text-flv-muted hover:text-flv-accent': cameraPreset !== preset.id,
            })}
          >
            {short ? (COMPACT_LABELS[preset.label] ?? preset.label) : preset.label}
          </button>
        ))}
      </RadioGroup>
    </div>
  )
}
