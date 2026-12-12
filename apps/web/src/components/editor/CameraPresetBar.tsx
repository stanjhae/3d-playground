import { cn } from '../../lib/cn'
import {
  useEditorStore,
  type CameraPreset,
} from '../../lib/editor-store'
import { showsPaintPane } from '../../lib/create-steps'
import { sleevePanels } from '../../lib/garments'
import { HOUSE_COPY } from '../../lib/house-copy'
import { chromeTextClass } from '../../lib/studio-chrome'
import { drawStageNote, placeTextPrompt } from '../../lib/surface-gesture'
import { usePlaceMiss } from '../../lib/place-miss'
import { useTouchFirst } from '../../lib/viewport'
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
  const presets = cameraBarPresets({ garmentId })
  // Too narrow for one line of the full names (the 3D pane beside the flat
  // sides, about 240 px at 1366; the pane is a size container,
  // `DualStudio`): the short names in two even rows, rather than a lone view
  // wrapped under the rest. Written out in full for Tailwind's scanner.
  const narrow =
    presets.length > 4
      ? { bar: '@max-[22rem]:grid @max-[22rem]:grid-cols-3', button: '@max-[22rem]:min-h-9', full: '@max-[22rem]:hidden', short: 'hidden @max-[22rem]:inline' }
      : { bar: '@max-[13rem]:grid @max-[13rem]:grid-cols-2', button: '@max-[13rem]:min-h-9', full: '@max-[13rem]:hidden', short: 'hidden @max-[13rem]:inline' }
  // With Draw on, a clear line on the stage says where a stroke lands and
  // how to turn the garment (client clip 2, 11 Dec).
  const drawing = useEditorStore((state) => state.designTool === 'draw' && !state.rotateView && showsPaintPane({ step: state.createStep }))
  const touch = useTouchFirst()
  // Tap to place on: the stage says where to tap (client clip 3, 11 Dec).
  const placing = useEditorStore((state) =>
    state.designTool === 'text' && state.paintTool === 'type' && showsPaintPane({ step: state.createStep })
      ? state.typeDraft.trim().length > 0
        ? 'word'
        : 'empty'
      : null,
  )
  const miss = usePlaceMiss((state) => state.miss)
  const note = placing
    ? placeTextPrompt({ touch, hasWord: placing === 'word', miss })
    : drawing
      ? drawStageNote({ preset: cameraPreset, label: presets.find((preset) => preset.id === cameraPreset)?.label ?? '', touch })
      : null

  return (
    // Laid over the stage: the garment is framed clear of it (`useStageFit`).
    <div data-stage-overlay className="relative flex max-w-full flex-col gap-1.5">
      {/* The design's colourways, when it has any, on a phone: at lg they are in the studio bar. */}
      {compact ? <ColourwaySwitch /> : null}
      {note ? (
        // Above the bar, out of the layout and the pointer's way.
        <p
          data-draw-stage-note={drawing && !placing ? '' : undefined}
          data-place-stage-note={placing ? '' : undefined}
          data-orbit-note={cameraPreset === 'orbit' ? '' : undefined}
          role="status"
          className="pointer-events-none absolute inset-x-0 bottom-full mb-1.5 text-center font-body text-sm font-medium text-flv-ink"
        >
          <span className="inline-block rounded-lg border border-flv-line bg-flv-paper px-3 py-1.5 shadow-sm">{note}</span>
        </p>
      ) : null}
      <RadioGroup
        as="nav"
        aria-label="Camera"
        className={cn('flex max-w-full rounded-xl border border-flv-line bg-flv-paper/92 py-1 whitespace-nowrap', {
          [`justify-center justify-items-center gap-x-1 px-1.5 ${narrow.bar}`]: !compact,
          // A phone: one line that scrolls sideways at its narrowest.
          'gap-x-0.5 overflow-x-auto px-1': compact,
        })}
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
            // The chosen view is a filled pill, as a chosen chip is, and each
            // view is at least 24px wide: "3/4" was 22px, and only its weight
            // said it was the one shown (MVP pass, 8 Dec).
            className={cn('group inline-flex min-h-11 min-w-8 items-center justify-center', compact ? '' : narrow.button, chromeTextClass())}
          >
            <span
              className={cn('rounded-full py-1', compact ? 'px-1.5' : 'px-2', {
                'bg-flv-ink text-white': cameraPreset === preset.id,
                'text-flv-muted group-hover:text-flv-ink': cameraPreset !== preset.id,
              })}
            >
            {compact ? (
              (COMPACT_LABELS[preset.label] ?? preset.label)
            ) : COMPACT_LABELS[preset.label] ? (
              <>
                <span className={narrow.full}>{preset.label}</span>
                <span className={narrow.short}>{COMPACT_LABELS[preset.label]}</span>
              </>
            ) : (
              preset.label
            )}
            </span>
          </button>
        ))}
      </RadioGroup>
    </div>
  )
}
