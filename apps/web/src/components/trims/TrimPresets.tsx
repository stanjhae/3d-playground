import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { choiceClass, chromeMutedClass } from '../../lib/studio-chrome'
import { RadioGroup } from '../ui/RadioGroup'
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
import { defaultSpot, panelLabelOf, panelScaleOf } from './trim-scale'

/** Where a preset goes from the keyboard: a label low on a front or back (the hem), mid-sleeve elsewhere; a pocket where a pocket would. */
export function presetSpot({ preset, panel }: { preset: TrimPresetId; panel: string }) {
  if (preset !== 'woven-label') {
    return defaultSpot({ kind: 'pocket', panel })
  }

  return panel === 'front' || panel === 'back' ? { x: 0.72, y: 0.1 } : { x: 0.5, y: 0.4 }
}

/**
 * The kinds of pocket Add pocket adds (client mockup, 15 Dec: the type
 * picked by picture first, then Add pocket): the plain patch pocket, and
 * the ready-made ones (`TRIM_PRESETS`): a tee's chest pocket, a cargo
 * pocket with its flap, button and pleat, and a woven label.
 */
export type PocketType = 'patch' | TrimPresetId

export const POCKET_TYPES: readonly { id: PocketType; label: string }[] = [
  { id: 'patch', label: 'Patch' },
  { id: 'chest-pocket', label: 'Chest' },
  { id: 'cargo-pocket', label: 'Cargo with flap' },
  { id: 'woven-label', label: 'Woven label' },
]

/** The preset a pocket type places; null for the plain patch pocket. */
export function pocketTypePreset({ type }: { type: PocketType }): TrimPresetId | null {
  return type === 'patch' ? null : type
}

/** What Add pocket says for the chosen type: a label is not a pocket. */
export function addPocketLabel({ type }: { type: PocketType }) {
  return type === 'woven-label' ? 'Add label' : 'Add pocket'
}

/**
 * A small drawing of each pocket type, as `CollarGlyph` draws collars: the
 * pocket on a patch of the garment, in the text colour, so it reads on a
 * chosen tile too.
 */
export function PocketGlyph({ type }: { type: PocketType }) {
  return (
    <svg viewBox="0 0 40 32" aria-hidden className="h-8 w-10 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round">
      {type === 'patch' ? (
        <>
          <path d="M11 6 H29 V24 Q29 27 26 27 H14 Q11 27 11 24 Z" fill="currentColor" fillOpacity={0.12} />
          <path d="M13 9 H27" strokeDasharray="2 2" opacity={0.6} />
        </>
      ) : null}
      {type === 'chest-pocket' ? (
        <>
          {/* A small pocket high on the chest, under the neckline. */}
          <path d="M6 4 Q20 12 34 4" opacity={0.45} />
          <path d="M22 14 H31 V23 Q31 25 29 25 H24 Q22 25 22 23 Z" fill="currentColor" fillOpacity={0.12} />
        </>
      ) : null}
      {type === 'cargo-pocket' ? (
        <>
          <path d="M10 10 H30 V28 H10 Z" fill="currentColor" fillOpacity={0.12} />
          <path d="M20 10 V28" opacity={0.45} />
          <path d="M9 5 H31 V12 H9 Z" fill="currentColor" fillOpacity={0.25} />
          <circle cx={20} cy={10} r={1.2} fill="currentColor" />
        </>
      ) : null}
      {type === 'woven-label' ? (
        <>
          <path d="M8 12 H32 V21 H8 Z" fill="currentColor" fillOpacity={0.2} />
          <path d="M12 16.5 H28" opacity={0.6} />
        </>
      ) : null}
    </svg>
  )
}

/**
 * The pocket type, as pictures before Add pocket (client mockup, 15 Dec),
 * in the shared choice look (`choiceClass`, tiles as the collar types are).
 * Choosing one places nothing: Add pocket adds the chosen type.
 */
export function PocketTypePicker({ type, onChange, disabled = false }: { type: PocketType; onChange: (type: PocketType) => void; disabled?: boolean }) {
  return (
    <RadioGroup aria-label="Pocket type" className="grid grid-cols-4 gap-1.5">
      {POCKET_TYPES.map((entry) => (
        <button
          key={entry.id}
          type="button"
          role="radio"
          aria-checked={type === entry.id}
          disabled={disabled}
          data-pocket-type={entry.id}
          onClick={() => onChange(entry.id)}
          className={cn(choiceClass({ selected: type === entry.id, shape: 'tile', padded: false }), 'flex min-w-11 flex-col items-center justify-start gap-0.5 px-1 py-1.5 text-center text-xs leading-tight')}
        >
          <PocketGlyph type={entry.id} />
          {entry.label}
        </button>
      ))}
    </RadioGroup>
  )
}

/** Places a pocket of `type` from the keyboard: on the side being worked on, where that type goes. */
export function placePocketType({ type, run }: { type: PocketType; run: (edit: TrimEdit, done: string) => boolean }) {
  const preset = pocketTypePreset({ type })
  const { document: design, paintPanel } = useEditorStore.getState()
  const id = newTrimId({ trims: design.trims, kind: 'pocket' })
  const name = preset ? TRIM_PRESETS[preset].label : 'Pocket'
  const edit = placePocketEdit({ id, panel: paintPanel, ...presetSpot({ preset: preset ?? 'chest-pocket', panel: paintPanel }), scale: panelScaleOf({ panel: paintPanel }), preset })
  const ok = run(edit, `${name} added on ${panelLabelOf({ panel: paintPanel })}. Arrow keys move it.`)

  if (ok) {
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-garment-trim="${CSS.escape(id)}"]`)?.focus())
  }

  return ok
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
          <button type="button" aria-pressed={!pocket.color} onClick={() => patch({ color: null }, `${name} in the garment’s cloth.`)} className={choiceClass({ selected: !pocket.color })}>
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
            className={choiceClass({ selected: Boolean(pocket.flap) })}
          >
            Flap
          </button>
          <button
            type="button"
            aria-pressed={Boolean(pocket.pleat)}
            onClick={() => patch({ pleat: pocket.pleat ? null : true }, pocket.pleat ? `${name} pleat taken out.` : `${name} has a box pleat.`)}
            className={choiceClass({ selected: Boolean(pocket.pleat) })}
          >
            Pleat
          </button>
        </div>
      )}
    </div>
  )
}
