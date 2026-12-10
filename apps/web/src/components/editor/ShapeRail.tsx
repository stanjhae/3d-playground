import { type CSSProperties, useEffect, useRef, useState } from 'react'

import { useEditorStore } from '../../lib/editor-store'
import {
  clampShapeValue,
  type GarmentShape,
  neutralShapeFor,
  type ShapeField,
  type ShapeSpec,
  shapeValueLabel,
} from '../../lib/garment-shape-params'
import { HOUSE_COPY } from '../../lib/house-copy'
import { chromeKickerClass, chromeMutedClass, chromeTextClass, railFrameClass } from '../../lib/studio-chrome'

/** The fields one slider moves: both of the pair (sleeves, legs) while they are mirrored. */
function linkedFields({ field, mirrored, spec }: { field: ShapeField; mirrored: boolean; spec: ShapeSpec }) {
  const pair: readonly ShapeField[] = spec.pair?.fields ?? []
  return mirrored && pair.includes(field) ? pair : [field]
}

function ShapeSlider({
  field,
  label,
  step,
  limits,
  value,
  onPreview,
  onCommit,
}: {
  field: ShapeField
  label: string
  step: number
  limits: { min: number; max: number }
  value: number
  onPreview: (value: number) => void
  onCommit: (value: number) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  // Where 0 (the original cut) falls along the track, 0-1; none when the range starts there.
  const origin = limits.min < 0 && limits.max > 0 ? -limits.min / (limits.max - limits.min) : null
  // The track fills from the original cut to the thumb, not from the left end:
  // a native fill a quarter of the way along at "0%" read as a change (visual audit, 6 Dec).
  const at = Math.min(1, Math.max(0, (value - limits.min) / (limits.max - limits.min)))
  const from = Math.min(origin ?? 0, at)
  const to = Math.max(origin ?? 0, at)
  const along = (fraction: number) => `calc(${fraction} * (100% - 1rem) + 0.5rem)`
  const track = `linear-gradient(to right, var(--color-flv-line) ${along(from)}, var(--color-flv-accent) ${along(from)}, var(--color-flv-accent) ${along(to)}, var(--color-flv-line) ${along(to)})`
  const commit = useRef(onCommit)
  commit.current = onCommit

  // The native change fires once, on release (or per key press): one undo step.
  useEffect(() => {
    const input = ref.current

    if (!input) {
      return
    }

    const listener = () => commit.current(Number.parseFloat(input.value))
    input.addEventListener('change', listener)
    return () => input.removeEventListener('change', listener)
  }, [])

  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-2">
        <span className={chromeMutedClass()}>{label}</span>
        <span className={chromeMutedClass()} data-shape-value={field}>
          {shapeValueLabel({ field, value })}
        </span>
      </span>
      <span className="relative flex items-center">
        {/*
          The original cut (0%) as a notch on the track. The ranges are not
          centred on it (sleeves go further out than in), so without the
          notch a "0%" thumb a quarter of the way along read as a mistake.
        */}
        {origin === null ? null : (
          <span
            aria-hidden
            data-shape-origin={field}
            data-tip="Original cut"
            className="pointer-events-none absolute top-1/2 h-5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-flv-ink/45"
            style={{ left: along(origin) }}
          />
        )}
        <input
          ref={ref}
          type="range"
          name={field}
          aria-label={label}
          aria-valuetext={shapeValueLabel({ field, value })}
          min={limits.min}
          max={limits.max}
          step={step}
          value={value}
          onChange={(event) => onPreview(Number.parseFloat(event.target.value))}
          className="flv-shape-range relative w-full"
          style={{ '--flv-shape-track': track } as CSSProperties}
        />
      </span>
      {origin === null ? null : (
        <span aria-hidden className="relative h-3 font-body text-[10px] leading-3 text-flv-muted">
          <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: along(origin) }}>
            Original
          </span>
        </span>
      )}
    </label>
  )
}

/**
 * Parametric shape: sliders that deform the garment's real model, the ones
 * its template's shape map offers (`shapeSpecFor`).
 */
export function ShapeRail({ spec }: { spec: ShapeSpec }) {
  const stored = useEditorStore((state) => state.document.shape)
  const preview = useEditorStore((state) => state.shapePreview)
  const previewShape = useEditorStore((state) => state.previewShape)
  const setShape = useEditorStore((state) => state.setShape)
  const shape: GarmentShape = preview ?? stored ?? neutralShapeFor({ spec })
  const value = (field: ShapeField) => shape[field] ?? 0
  const pair = spec.pair
  const [mirrored, setMirrored] = useState(() => !pair || value(pair.fields[0]) === value(pair.fields[1]))

  const patchFor = ({ field, value: next }: { field: ShapeField; value: number }) =>
    Object.fromEntries(
      linkedFields({ field, mirrored, spec }).map((linked) => [linked, clampShapeValue({ field: linked, value: next, spec })]),
    ) as GarmentShape

  return (
    <aside className={railFrameClass()} data-testid="shape-rail">
      <p className={chromeKickerClass()}>{HOUSE_COPY.cut}</p>
      {pair ? (
        <label className={`flex min-h-11 items-center gap-2 ${chromeTextClass()}`}>
          <input
            type="checkbox"
            checked={mirrored}
            onChange={(event) => {
              const next = event.target.checked
              setMirrored(next)

              // Locking evens the pair out to the wearer's left one.
              if (next && value(pair.fields[0]) !== value(pair.fields[1])) {
                setShape({ shape: { [pair.fields[1]]: value(pair.fields[0]) } })
              }
            }}
            // 24 px, the smallest tap target (WCAG 2.5.8; beta audit P2-7).
            className="size-6 shrink-0 accent-flv-accent"
          />
          {pair.label}
        </label>
      ) : null}
      {spec.controls
        .filter((control) => !(mirrored && pair && control.field === pair.fields[1]))
        .map((control) => (
          <ShapeSlider
            key={control.field}
            field={control.field}
            label={mirrored && pair && control.field === pair.fields[0] ? pair.together : control.label}
            step={control.step}
            limits={spec.limits[control.field]!}
            value={value(control.field)}
            onPreview={(next) => previewShape({ shape: { ...shape, ...patchFor({ field: control.field, value: next }) } })}
            onCommit={(next) => setShape({ shape: patchFor({ field: control.field, value: next }) })}
          />
        ))}
      <button
        type="button"
        disabled={!stored}
        onClick={() => {
          setShape({ shape: neutralShapeFor({ spec }) })
        }}
        className={`min-h-11 border border-flv-line px-3 text-flv-muted hover:text-flv-accent disabled:opacity-40 ${chromeTextClass()}`}
      >
        Reset shape
      </button>
    </aside>
  )
}
