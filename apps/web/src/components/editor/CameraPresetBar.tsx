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
    <div className="relative flex max-w-full flex-col gap-1.5">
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
        className={cn('flex justify-center rounded-xl border border-flv-line bg-flv-paper/92 py-2', {
          'flex-wrap gap-x-3 px-3': !compact,
          'max-w-full flex-nowrap gap-x-2.5 overflow-x-auto px-2.5 whitespace-nowrap': compact,
        })}
      >
        {cameraBarPresets({ garmentId }).map((preset) => (
          <button
            key={preset.id}
            type="button"
            role="radio"
            aria-label={preset.label}
            aria-checked={cameraPreset === preset.id}
            onClick={() => {
              setCameraPreset({ cameraPreset: preset.id })
            }}
            className={cn('min-h-11', chromeTextClass(), {
              'text-flv-accent': cameraPreset === preset.id,
              'text-flv-muted hover:text-flv-accent': cameraPreset !== preset.id,
            })}
          >
            {compact ? (COMPACT_LABELS[preset.label] ?? preset.label) : preset.label}
          </button>
        ))}
      </RadioGroup>
    </div>
  )
}
