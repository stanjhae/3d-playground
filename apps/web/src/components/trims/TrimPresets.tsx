import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { PLACEMENT_COPY } from '../../lib/placement-copy'
import { announce } from '../../lib/studio-announcer'
import { chromeMutedClass } from '../../lib/studio-chrome'
import {
  type GarmentPocket,
  POCKET_SWATCHES,
  TRIM_LIMITS,
  TRIM_PRESETS,
  type TrimEdit,
  type TrimPresetId,
  isLabel,
  newTrimId,
  placePocketEdit,
} from '../../lib/trims/garment-trims'
import { useTrimPlacing } from '../../lib/trims/trim-view'
import { useTouchFirst } from '../../lib/viewport'
import { trimButtonClass } from './trim-fields'
import { defaultSpot, panelLabelOf, panelScaleOf } from './trim-scale'

const PRESET_IDS = Object.keys(TRIM_PRESETS) as TrimPresetId[]

/** Where a preset goes from the keyboard: a label low on a front or back (the hem), mid-sleeve elsewhere; a pocket where a pocket would. */
function presetSpot({ preset, panel }: { preset: TrimPresetId; panel: string }) {
  if (preset !== 'woven-label') {
    return defaultSpot({ kind: 'pocket', panel })
  }

  return panel === 'front' || panel === 'back' ? { x: 0.72, y: 0.1 } : { x: 0.5, y: 0.4 }
}

/**
 * Ready-made trims (client feedback, 11 Dec): a tee's chest pocket, a
 * trouser's cargo pocket (flap, button and pleat) and a woven label for a
 * sleeve or hem. Picked like Add pocket: then a tap or click on a side or
 * the garment places it; from the keyboard it goes on the side being
 * worked on.
 */
export function TrimPresets({ run, full }: { run: (edit: TrimEdit, done: string) => boolean; full: boolean }) {
  const placing = useTrimPlacing((state) => (state.kind === 'pocket' ? (state.preset ?? null) : null))
  const touch = useTouchFirst()

  function pick(preset: TrimPresetId, fromKeyboard: boolean) {
    if (placing === preset) {
      useTrimPlacing.setState({ kind: null, preset: null })
      return
    }

    const name = TRIM_PRESETS[preset].label

    if (!fromKeyboard) {
      useTrimPlacing.setState({ kind: 'pocket', preset })
      announce({ message: PLACEMENT_COPY.trimPrompt({ kind: name.toLowerCase(), touch }) })
      return
    }

    const { document: design, paintPanel } = useEditorStore.getState()
    const id = newTrimId({ trims: design.trims, kind: 'pocket' })
    const ok = run(placePocketEdit({ id, panel: paintPanel, ...presetSpot({ preset, panel: paintPanel }), scale: panelScaleOf({ panel: paintPanel }), preset }), `${name} added on ${panelLabelOf({ panel: paintPanel })}. Arrow keys move it.`)

    if (ok) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-garment-trim="${CSS.escape(id)}"]`)?.focus())
    }
  }

  return (
    <div className="flex flex-col gap-1" role="group" aria-label="Ready-made trims">
      <p className={chromeMutedClass()}>Ready-made</p>
      <div className="flex flex-wrap gap-2">
        {PRESET_IDS.map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={full}
            aria-pressed={placing === preset}
            data-trim-preset={preset}
            // A keyboard press (no pointer, so `detail` 0) places it at once; a click waits for one on a side or the garment.
            onClick={(event) => pick(preset, event.detail === 0)}
            className={cn(trimButtonClass, { 'border-flv-accent text-flv-accent': placing === preset })}
          >
            {placing === preset ? PLACEMENT_COPY.trimPlacing({ touch }) : TRIM_PRESETS[preset].label}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * A picked pocket's or label's look: its own cloth colour (or the
 * garment's), and for a pocket a flap with a button and a pleat.
 */
export function PocketLookFields({ pocket, name, run }: { pocket: GarmentPocket; name: string; run: (edit: TrimEdit, done: string) => boolean }) {
  const scale = () => panelScaleOf({ panel: pocket.panel })
  const patch = (change: Extract<TrimEdit, { type: 'pocket' }>['patch'], done: string) => run({ type: 'pocket', id: pocket.id, patch: change, scale: scale() }, done)
  const flapRoom = !pocket.sewn.includes('top') && pocket.h >= TRIM_LIMITS.flapMm.min

  return (
    <div className="flex flex-col gap-2" data-testid="pocket-look">
      <fieldset className="flex flex-col gap-1">
        <legend className={chromeMutedClass()}>Cloth</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" aria-pressed={!pocket.color} onClick={() => patch({ color: null }, `${name} in the garment’s cloth.`)} className={cn(trimButtonClass, { 'border-flv-accent text-flv-accent': !pocket.color })}>
            Garment’s
          </button>
          {POCKET_SWATCHES.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`${isLabel(pocket) ? 'Label' : 'Pocket'} colour ${color}`}
              aria-pressed={pocket.color === color}
              onClick={() => patch({ color }, `${name} colour changed.`)}
              className={cn('size-8 rounded-full border border-flv-line pointer-coarse:size-11', { 'ring-2 ring-flv-accent ring-offset-2': pocket.color === color })}
              style={{ background: color }}
            />
          ))}
          <input
            type="color"
            name="pocket-colour"
            aria-label={`Another ${isLabel(pocket) ? 'label' : 'pocket'} colour`}
            value={pocket.color ?? '#f3efe6'}
            onChange={(event) => patch({ color: event.target.value as `#${string}` }, `${name} colour changed.`)}
            className="size-8 border border-flv-line bg-flv-paper pointer-coarse:size-11"
          />
        </div>
      </fieldset>
      {isLabel(pocket) ? null : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={Boolean(pocket.flap)}
            disabled={!pocket.flap && !flapRoom}
            title={!pocket.flap && !flapRoom ? 'A flap needs the top open.' : undefined}
            onClick={() => patch({ flap: pocket.flap ? null : { h: Math.min(55, pocket.h), button: true } }, pocket.flap ? `${name} flap taken off.` : `${name} has a flap and button.`)}
            className={cn(trimButtonClass, { 'border-flv-accent text-flv-accent': Boolean(pocket.flap) })}
          >
            Flap
          </button>
          <button
            type="button"
            aria-pressed={Boolean(pocket.pleat)}
            onClick={() => patch({ pleat: pocket.pleat ? null : true }, pocket.pleat ? `${name} pleat taken out.` : `${name} has a box pleat.`)}
            className={cn(trimButtonClass, { 'border-flv-accent text-flv-accent': Boolean(pocket.pleat) })}
          >
            Pleat
          </button>
        </div>
      )}
    </div>
  )
}
