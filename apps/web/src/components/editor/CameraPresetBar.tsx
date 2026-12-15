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

/**
 * The line the stage shows while Draw or Text's Tap to place is on: where a
 * stroke lands and how to turn the garment (client clip 2, 11 Dec), or where
 * to tap for the word (client clip 3). Null when neither applies.
 */
function useStageNote() {
  const cameraPreset = useEditorStore((state) => state.cameraPreset)
  const garmentId = useEditorStore((state) => state.garmentId)
  const drawing = useEditorStore((state) => state.designTool === 'draw' && !state.rotateView && showsPaintPane({ step: state.createStep }))
  const touch = useTouchFirst()
  const placing = useEditorStore((state) =>
    state.designTool === 'text' && state.paintTool === 'type' && showsPaintPane({ step: state.createStep })
      ? state.typeDraft.trim().length > 0
        ? 'word'
        : 'empty'
      : null,
  )
  const miss = usePlaceMiss((state) => state.miss)
  const label = cameraBarPresets({ garmentId }).find((preset) => preset.id === cameraPreset)?.label ?? ''
  const text = placing
    ? placeTextPrompt({ touch, hasWord: placing === 'word', miss })
    : drawing
      ? drawStageNote({ preset: cameraPreset, label, touch })
      : null

  return text ? { text, kind: placing ? ('place' as const) : ('draw' as const), orbit: cameraPreset === 'orbit' } : null
}

/**
 * The stage's note, in the flow wherever it is put, so it is never laid over
 * the garment (client, 15 Dec: it covered the hem). `only` limits it to one
 * kind: a phone shows Draw's at the head of the tool sheet, and Text's is
 * already said in the Text panel there.
 */
export function StageNote({
  only,
  line = false,
  className,
}: {
  only?: 'draw' | 'place'
  /** A plain line of small type (a phone's sheet head, where room is short) rather than a card. */
  line?: boolean
  className?: string
}) {
  const note = useStageNote()

  if (!note || (only && note.kind !== only)) {
    return null
  }

  return (
    <p
      data-draw-stage-note={note.kind === 'draw' ? '' : undefined}
      data-place-stage-note={note.kind === 'place' ? '' : undefined}
      data-orbit-note={note.orbit ? '' : undefined}
      role="status"
      className={cn('text-center font-body font-medium text-flv-ink', line ? 'text-xs leading-snug' : 'text-sm', className)}
    >
      {line ? note.text : <span className="inline-block rounded-lg border border-flv-line bg-flv-paper px-3 py-1.5 shadow-sm">{note.text}</span>}
    </p>
  )
}

export function CameraPresetBar({
  compact = false,
  note = true,
}: {
  /** Phones: one row that never wraps over the garment, with short sleeve labels. */
  compact?: boolean
  /**
   * The stage's note above the views (`StageNote`), in the bar's own flow,
   * so the garment is framed clear of it (`useStageFit`). Off on a phone,
   * where it heads the tool sheet instead and the stage keeps its size.
   */
  note?: boolean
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

  return (
    // Laid over the stage: the garment is framed clear of it, its note included (`useStageFit`).
    <div data-stage-overlay className="relative flex max-w-full flex-col gap-1.5">
      {/* The design's colourways, when it has any, on a phone: at lg they are in the studio bar. */}
      {compact ? <ColourwaySwitch /> : null}
      {note ? <StageNote className="pointer-events-none" /> : null}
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
