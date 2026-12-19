import { useEffect, useId, useState } from 'react'

import { CANONICAL_LIMITS } from '../../lib/canonical-document'
import { cn } from '../../lib/cn'
import { isCanonicalGarment } from '../../lib/concept-flags'
import { useEditorStore, useSelectionIds } from '../../lib/editor-store'
import { garmentPanels } from '../../lib/garments'
import { selectedTextLayer } from '../../lib/layer-hit'
import { chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { REPEAT_SPACING, repeatMessage } from '../../lib/text-repeat'
import { oneLineText } from '../../lib/text-style'
import { OptionGroup } from '../ui/OptionGroup'

const buttonClass = cn(
  'min-h-11 flex-1 rounded-lg border border-flv-line px-3 text-flv-ink hover:border-flv-accent hover:text-flv-accent disabled:opacity-50',
  chromeTextClass(),
)

const DEGREES = 180 / Math.PI

/**
 * Repeats the picked word over its side or every side (client review,
 * 19 Dec), as "Fill a whole side" does for a graphic. The copies are
 * ordinary words, a group on each side; one undo takes them off.
 */
export function TextRepeat() {
  const selection = useSelectionIds()
  const garmentId = useEditorStore((state) => state.garmentId)
  const selected = useEditorStore((state) => selectedTextLayer({ document: state.document, selectedLayerId: state.selectedLayerId }))
  const repeatText = useEditorStore((state) => state.repeatText)
  const word = selection.length > 1 ? null : selected
  const [spacing, setSpacing] = useState<number>(REPEAT_SPACING.initial)
  const [degrees, setDegrees] = useState(0)
  // What the last repeat did, said while the word it was made from stays picked.
  const [done, setDone] = useState<{ layerId: string; message: string } | null>(null)
  const helpId = useId()
  const turned = Math.round((word?.rotation ?? 0) * DEGREES)
  const wordId = word?.id

  // Starts at the word's own angle, and follows it.
  useEffect(() => {
    if (wordId) {
      setDegrees(turned)
      setDone(null)
    }
  }, [wordId, turned])

  if (!isCanonicalGarment({ garmentId })) {
    return null
  }

  if (!word) {
    return done && selected?.id === done.layerId ? (
      <p role="status" data-text-repeated className="rounded-lg bg-flv-soft px-3 py-2 font-body text-sm text-flv-ink">
        {done.message}
      </p>
    ) : null
  }

  const layerId = word.id
  const side = (garmentPanels({ garmentId }).find((panel) => panel.id === word.panel)?.label ?? 'front').toLowerCase()

  function repeat({ sides }: { sides: 'this' | 'all' }) {
    const result = repeatText({ layerId, sides, spacing, angle: degrees / DEGREES })

    if (result) {
      setDone({ layerId, message: repeatMessage({ result, side, limit: CANONICAL_LIMITS.layersPerPanel }) })
    }
  }

  return (
    <OptionGroup id="text.repeat" title="Repeat" defaultOpen>
      <p id={helpId} className={chromeMutedClass()}>
        Covers the {side}, or every side, with “{oneLineText(word.content)}”. Spacing is approximate: it shifts so the words reach every edge.
      </p>
      <fieldset disabled={word.locked === true} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          <span className={cn('flex justify-between', chromeMutedClass())}>
            <span>Spacing</span>
            <span aria-hidden className="tabular-nums">about {spacing}×</span>
          </span>
          <input
            type="range"
            min={REPEAT_SPACING.min}
            max={REPEAT_SPACING.max}
            step={REPEAT_SPACING.step}
            value={spacing}
            aria-label="Repeat spacing"
            aria-valuetext={`about ${spacing} times the word’s height`}
            onChange={(event) => setSpacing(Number(event.target.value))}
            className="min-h-9 w-full accent-flv-accent"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className={cn('flex justify-between', chromeMutedClass())}>
            <span>Angle</span>
            <span aria-hidden className="tabular-nums">{degrees}°</span>
          </span>
          <input
            type="range"
            min={-180}
            max={180}
            step={5}
            value={degrees}
            aria-label="Repeat angle"
            aria-valuetext={`${degrees} degrees`}
            onChange={(event) => setDegrees(Number(event.target.value))}
            className="min-h-9 w-full accent-flv-accent"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-describedby={helpId} className={buttonClass} onClick={() => repeat({ sides: 'this' })}>
            Repeat over this side
          </button>
          <button type="button" aria-describedby={helpId} className={buttonClass} onClick={() => repeat({ sides: 'all' })}>
            Repeat over all sides
          </button>
        </div>
      </fieldset>
      {done ? (
        <p role="status" data-text-repeated className="font-body text-sm text-flv-ink">
          {done.message}
        </p>
      ) : null}
    </OptionGroup>
  )
}
