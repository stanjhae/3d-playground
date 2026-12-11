import { cn } from '../../lib/cn'
import { POCKET_EDGES, type PocketEdge } from '../../lib/pattern/pattern-document'
import { choiceClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'

/**
 * Fields both kinds of trims use: the Pattern editor's (`TrimTools.tsx`,
 * real cloth) and the studio's Trims tool (trims anywhere). A size in
 * millimetres that commits on Enter or on leaving it, and a pocket's sewn
 * edges.
 */

/** A trim choice in the studio's one choice style (`choiceClass`, client photo 11). */
export const trimButtonClass = choiceClass({ selected: false })
export const trimFieldClass = cn('min-h-11 w-24 border border-flv-line bg-flv-paper px-2 text-flv-ink', chromeTextClass())

export const EDGE_LABELS: Record<PocketEdge, string> = { top: 'Top', right: 'Right side', bottom: 'Bottom', left: 'Left side' }

/** A number field that commits on Enter or leaving it, so typing doesn't redraw at every digit. */
export function MmField({
  name,
  label,
  value,
  limits,
  step = 5,
  apply,
}: {
  name: string
  label: string
  value: number
  limits: { min: number; max: number }
  step?: number
  apply: (mm: number) => void
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className={chromeMutedClass()}>{label}</span>
      <input
        type="number"
        name={name}
        min={limits.min}
        max={limits.max}
        step={step}
        defaultValue={value}
        key={`${name}:${value}`}
        onBlur={(event) => {
          const parsed = Number.parseInt(event.target.value, 10)
          const mm = Number.isFinite(parsed) ? parsed : value

          if (mm !== value) {
            apply(mm)
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            ;(event.target as HTMLInputElement).blur()
          }
        }}
        className={trimFieldClass}
      />
    </label>
  )
}

/** Which of a pocket's edges are sewn down: two or three; the rest are its mouth. */
export function SewnEdgesField({ sewn, hint, onToggle }: { sewn: readonly PocketEdge[]; hint: string; onToggle: (edge: PocketEdge, sewn: PocketEdge[]) => void }) {
  return (
    <>
      <fieldset className="flex flex-wrap gap-x-3 gap-y-1">
        <legend className={chromeMutedClass()}>Sewn edges (two or three; the rest stay open)</legend>
        {POCKET_EDGES.map((edge) => {
          const on = sewn.includes(edge)

          return (
            <label key={edge} className={cn('flex min-h-11 items-center gap-2 text-flv-ink', chromeTextClass())}>
              <input
                type="checkbox"
                name={`sewn-${edge}`}
                checked={on}
                onChange={() => onToggle(edge, on ? sewn.filter((entry) => entry !== edge) : [...sewn, edge])}
                className="accent-flv-accent"
              />
              {EDGE_LABELS[edge]}
            </label>
          )
        })}
      </fieldset>
      {hint ? (
        <p className={chromeMutedClass()} role="status">
          {hint}
        </p>
      ) : null}
    </>
  )
}
