import { useEffect, useState } from 'react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { PLACEMENT_COPY } from '../../lib/placement-copy'
import { choiceClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import {
  BAND_KINDS,
  BAND_NAMES,
  type BandKind,
  type ButtonStyle,
  DEFAULT_BAND_MM,
  type GarmentButton,
  type GarmentPocket,
  METAL_FINISHES,
  PATCH_SHAPES,
  PATCH_SHAPE_NAMES,
  PATCH_SWATCHES,
  type PatchShape,
  TRIM_LIMITS,
  type TrimEdit,
  type TrimKind,
  buttonSizeLimits,
  metalName,
  patchShapeOf,
} from '../../lib/trims/garment-trims'
import { useGarmentTrimView } from '../../lib/trims/trim-view'
import { useTouchFirst } from '../../lib/viewport'
import { OptionGroup } from '../ui/OptionGroup'
import { MmField, trimButtonClass, trimFieldClass } from './trim-fields'
import { panelScaleOf } from './trim-scale'

/**
 * More trims (client feedback, 15 Dec: "next in line"): sewn-on patches,
 * rivets and snaps, and ribbed cuffs and hem band, in the Pockets &
 * buttons panel beside the trims it already had, in the same choice style.
 * A patch, rivet or snap is added like a pocket or a button (a tap or
 * click on a side or the garment, or straight onto the side from the
 * keyboard), then dragged, resized by its corners and picked to change it.
 */

type Run = (edit: TrimEdit, done: string) => boolean
type Add = (kind: TrimKind, fromKeyboard: boolean) => void

function count(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`
}

/** Graphics that read as a patch's badge, from the library. */
export const PATCH_GRAPHICS = ['star-five', 'heart', 'lightning', 'logo-crown', 'anchor', 'mark-shield-classic', 'mark-laurel-wreath', 'skull'] as const

/** Thread for a patch's words or graphic: ecru, black, gold, red, navy, white. */
export const PATCH_INKS = ['#efe8d8', '#1d1b19', '#c99a2e', '#b3262e', '#1f2a44', '#ffffff'] as const

/** Add patch, and Add rivet / Add snap: one group each, as Pockets and Buttons. */
export function MoreTrimGroups({ add, placing, fullPockets, fullButtons }: { add: Add; placing: TrimKind | null; fullPockets: boolean; fullButtons: boolean }) {
  const trims = useEditorStore((state) => state.document.trims)
  const touch = useTouchFirst()
  const patches = (trims?.pockets ?? []).filter((pocket) => pocket.style === 'patch').length
  const rivets = (trims?.buttons ?? []).filter((button) => button.style === 'rivet').length
  const snaps = (trims?.buttons ?? []).filter((button) => button.style === 'snap').length
  const addButton = (kind: 'patch' | ButtonStyle, label: string, disabled: boolean) => (
    <button
      key={kind}
      type="button"
      disabled={disabled}
      aria-pressed={placing === kind}
      data-trim-add={kind}
      // A keyboard press (no pointer, so `detail` 0) places it at once; a click waits for one on a side or the garment.
      onClick={(event) => add(kind, event.detail === 0)}
      className={choiceClass({ selected: placing === kind })}
    >
      {placing === kind ? PLACEMENT_COPY.trimPlacing({ touch }) : label}
    </button>
  )

  return (
    <>
      <OptionGroup id="trims.patch" title="Sewn-on patches" summary={count(patches, 'patch', 'patches')}>
        {addButton('patch', 'Add sewn-on patch', fullPockets)}
        <p className={chromeMutedClass()}>Sewn on all round, in its own cloth: a rectangle, circle or shield, with words or a graphic.</p>
      </OptionGroup>
      <OptionGroup id="trims.stud" title="Rivets & snaps" summary={`${count(rivets, 'rivet')}, ${count(snaps, 'snap')}`}>
        <div className="flex flex-wrap gap-2">
          {addButton('rivet', 'Add rivet', fullButtons)}
          {addButton('snap', 'Add snap', fullButtons)}
        </div>
        <p className={chromeMutedClass()}>Metal: a rivet holds a corner, a snap closes in place of a button.</p>
      </OptionGroup>
    </>
  )
}

/** Ribbed cuffs and a ribbed hem band: on or off, how deep, and their own colour or the garment's. */
export function BandFields({ run }: { run: Run }) {
  const trims = useEditorStore((state) => state.document.trims)
  const cuffsRefusal = useGarmentTrimView((state) => state.cuffsRefusal)
  const hemRefusal = useGarmentTrimView((state) => state.hemRefusal)
  const refusal: Record<BandKind, string | null> = { cuffs: cuffsRefusal, hem: hemRefusal }
  const on = BAND_KINDS.filter((kind) => trims?.[kind])

  return (
    <OptionGroup id="trims.bands" title="Ribbed cuffs & hem" summary={on.length ? on.map((kind) => BAND_NAMES[kind]).join(', ') : 'None'}>
      <div className="flex flex-col gap-3" data-testid="band-fields">
        {BAND_KINDS.map((kind) => {
          const band = trims?.[kind]
          const refused = refusal[kind]
          const name = BAND_NAMES[kind]

          return (
            <fieldset key={kind} className="flex flex-col gap-2" data-band={kind}>
              <legend className="sr-only">{name}</legend>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(band)}
                disabled={Boolean(refused) && !band}
                data-band-toggle={kind}
                onClick={() => run({ type: 'band', band: kind, value: band ? null : { height: DEFAULT_BAND_MM[kind] } }, band ? `${name} taken off.` : `${name} on.`)}
                className={choiceClass({ selected: Boolean(band) })}
              >
                {name}
              </button>
              {refused ? (
                <p className={chromeMutedClass()} data-testid={`${kind}-refusal`}>
                  {refused}
                </p>
              ) : null}
              {band ? (
                <div className="flex flex-wrap items-end gap-2">
                  <MmField name={`${kind}-height`} label="Depth, mm" value={band.height} limits={TRIM_LIMITS.bandMm} step={5} apply={(height) => run({ type: 'band', band: kind, value: { ...band, height } }, `${name} ${height} mm deep`)} />
                  <label className="flex flex-col gap-1">
                    <span className={chromeMutedClass()}>Colour</span>
                    <span className="flex min-h-11 items-center gap-2">
                      <input
                        type="color"
                        name={`${kind}-colour`}
                        value={band.color ?? '#f3efe6'}
                        onChange={(event) => run({ type: 'band', band: kind, value: { ...band, color: event.target.value as `#${string}` } }, `${name} colour changed.`)}
                        className="size-11 border border-flv-line bg-flv-paper"
                      />
                      {band.color ? (
                        <button type="button" onClick={() => run({ type: 'band', band: kind, value: { height: band.height } }, `${name} matches the garment.`)} className={trimButtonClass}>
                          Match garment
                        </button>
                      ) : (
                        <span className={chromeMutedClass()}>Matches the garment</span>
                      )}
                    </span>
                  </label>
                </div>
              ) : null}
            </fieldset>
          )
        })}
      </div>
    </OptionGroup>
  )
}

const swatchClass = (on: boolean) => cn('size-8 rounded-full border border-flv-line pointer-coarse:size-11', { 'ring-2 ring-flv-accent ring-offset-2': on })
const graphicName = (graphic: string) => graphic.replace(/^(mark|logo)-/, '').replace(/-/g, ' ')

/** A picked patch: its shape, size, cloth, and its words or graphic in their thread colour. */
export function PatchFields({ pocket, name, run }: { pocket: GarmentPocket; name: string; run: Run }) {
  const shape = patchShapeOf(pocket)
  const scale = () => panelScaleOf({ panel: pocket.panel })
  const patch = (change: Extract<TrimEdit, { type: 'pocket' }>['patch'], done: string) => run({ type: 'pocket', id: pocket.id, patch: change, scale: scale() }, done)
  const limits = TRIM_LIMITS.patchMm
  const [words, setWords] = useState(pocket.text ?? '')

  // Undo, or another patch picked, brings its own words.
  useEffect(() => setWords(pocket.text ?? ''), [pocket.id, pocket.text])

  return (
    <div className="flex flex-col gap-2" data-testid="patch-fields">
      <div role="radiogroup" aria-label="Patch shape" className="grid grid-cols-3 gap-1.5">
        {PATCH_SHAPES.map((each) => (
          <button
            key={each}
            type="button"
            role="radio"
            aria-checked={shape === each}
            data-patch-shape={each}
            onClick={() => shape !== each && patch({ shape: each }, `${name} is a ${PATCH_SHAPE_NAMES[each].toLowerCase()}.`)}
            className={cn(choiceClass({ selected: shape === each, shape: 'tile', padded: false }), 'flex min-h-11 flex-col items-center gap-0.5 px-1 py-1.5')}
          >
            <PatchGlyph shape={each} />
            {PATCH_SHAPE_NAMES[each]}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <MmField name="patch-width" label={shape === 'circle' ? 'Across, mm' : 'Width, mm'} value={pocket.w} limits={limits} apply={(w) => patch({ w }, `${name} ${(w / 10).toFixed(1)} cm ${shape === 'circle' ? 'across' : 'wide'}`)} />
        {shape === 'circle' ? null : <MmField name="patch-height" label="Height, mm" value={pocket.h} limits={limits} apply={(h) => patch({ h }, `${name} ${(h / 10).toFixed(1)} cm high`)} />}
        {shape === 'rect' ? (
          <MmField name="patch-corner" label="Corners, mm" value={pocket.r ?? 0} limits={TRIM_LIMITS.pocketRadiusMm} apply={(r) => patch({ r }, r ? `${name} corners rounded ${r} mm` : `${name} corners square`)} />
        ) : null}
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className={chromeMutedClass()}>Cloth</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          {PATCH_SWATCHES.map((color) => (
            <button key={color} type="button" aria-label={`Patch colour ${color}`} aria-pressed={pocket.color === color} onClick={() => patch({ color }, `${name} colour changed.`)} className={swatchClass(pocket.color === color)} style={{ background: color }} />
          ))}
          <input
            type="color"
            name="patch-colour"
            aria-label="Another patch colour"
            value={pocket.color ?? '#ffffff'}
            onChange={(event) => patch({ color: event.target.value as `#${string}` }, `${name} colour changed.`)}
            className={cn('size-8 border border-flv-line bg-flv-paper pointer-coarse:size-11', chromeTextClass())}
          />
        </div>
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className={chromeMutedClass()}>Words (up to {TRIM_LIMITS.patchText})</span>
        <input
          type="text"
          name="patch-words"
          maxLength={TRIM_LIMITS.patchText}
          value={words}
          placeholder="e.g. FLV"
          onChange={(event) => setWords(event.target.value)}
          onBlur={() => {
            const text = words.trim()
            if (text === (pocket.text ?? '')) return
            patch({ text: text ? text : null }, text ? `${name} reads “${text}”.` : `${name} words taken off.`)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
          }}
          className={cn(trimFieldClass, 'w-44')}
        />
      </label>
      <fieldset className="flex flex-col gap-1">
        <legend className={chromeMutedClass()}>Or a graphic</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          {PATCH_GRAPHICS.map((graphic) => (
            <button
              key={graphic}
              type="button"
              aria-label={`Patch graphic: ${graphicName(graphic)}`}
              aria-pressed={pocket.graphic === graphic}
              data-patch-graphic={graphic}
              onClick={() => {
                const off = pocket.graphic === graphic
                if (!off) setWords('')
                patch(off ? { graphic: null } : { graphic }, off ? `${name} graphic taken off.` : `${name} carries a ${graphicName(graphic)}.`)
              }}
              className={cn(choiceClass({ selected: pocket.graphic === graphic, shape: 'tile', padded: false }), 'grid size-11 place-items-center')}
            >
              <img src={`/graphics/${graphic}.svg`} alt="" className="size-7" draggable={false} />
            </button>
          ))}
        </div>
      </fieldset>
      {pocket.text || pocket.graphic ? (
        <fieldset className="flex flex-col gap-1">
          <legend className={chromeMutedClass()}>Thread</legend>
          <div className="flex flex-wrap items-center gap-1.5">
            {PATCH_INKS.map((ink) => (
              <button key={ink} type="button" aria-label={`Thread colour ${ink}`} aria-pressed={pocket.ink === ink} onClick={() => patch({ ink }, `${name} thread changed.`)} className={swatchClass(pocket.ink === ink)} style={{ background: ink }} />
            ))}
          </div>
        </fieldset>
      ) : null}
    </div>
  )
}

/** A patch shape as a small outline, for its choice. */
export function PatchGlyph({ shape }: { shape: PatchShape }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true">
      {shape === 'circle' ? <circle cx={12} cy={12} r={8.5} fill="none" stroke="currentColor" strokeWidth={1.5} /> : null}
      {shape === 'rect' ? <rect x={4} y={5} width={16} height={14} rx={2} fill="none" stroke="currentColor" strokeWidth={1.5} /> : null}
      {shape === 'shield' ? <path d="M5 4 H19 V11 Q19 17 12 21 Q5 17 5 11 Z" fill="none" stroke="currentColor" strokeWidth={1.5} /> : null}
    </svg>
  )
}

/** A picked rivet or snap: its size in its own range and its metal finish. */
export function StudFields({ button, name, run }: { button: GarmentButton; name: string; run: Run }) {
  const scale = () => panelScaleOf({ panel: button.panel })

  return (
    <div className="flex flex-wrap items-end gap-2" data-testid="stud-fields">
      <MmField name="stud-size" label="Across, mm" value={button.size} limits={buttonSizeLimits(button)} step={1} apply={(size) => run({ type: 'button', id: button.id, patch: { size }, scale: scale() }, `${name} ${(size / 10).toFixed(1)} cm across`)} />
      <fieldset className="flex flex-col gap-1">
        <legend className={chromeMutedClass()}>Finish</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          {METAL_FINISHES.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`${metalName(color)} finish`}
              aria-pressed={button.color === color}
              data-metal={color}
              onClick={() => run({ type: 'button', id: button.id, patch: { color }, scale: scale() }, `${name} in ${metalName(color).toLowerCase()}.`)}
              className={swatchClass(button.color === color)}
              style={{ background: `radial-gradient(circle at 35% 30%, #ffffffaa, ${color} 55%)` }}
            />
          ))}
        </div>
      </fieldset>
    </div>
  )
}
