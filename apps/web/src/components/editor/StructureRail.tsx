import { nextCreateStep } from '../../lib/create-steps'
import { useEditorStore, usePatternAvailable, useShapeSpec } from '../../lib/editor-store'
import { FLV_COPY } from '../../lib/flv-copy'
import { garmentStructural } from '../../lib/garments'
import { HOUSE_COPY } from '../../lib/house-copy'
import { studioEntries } from '../../lib/studio-entries'
import { ShapeRail } from './ShapeRail'
import { openRailEntry } from './StudioRail'
import {
  chromeKickerClass,
  choiceClass,
  chromeMutedClass,
  emptyStepClass,
  railFrameClass,
} from '../../lib/studio-chrome'

/** Whether this build has the Sewing pattern & pockets entry. */
const SEWING = studioEntries().some((entry) => entry.id === 'sewing')

/** The Garment step's Cut: sliders for the garment's length, sleeves and width, and nothing else. */
export function StructureRail() {
  const garmentId = useEditorStore((state) => state.garmentId)
  const structural = useEditorStore((state) => state.document.structural)
  const setStructural = useEditorStore((state) => state.setStructural)
  const createStep = useEditorStore((state) => state.createStep)
  const setCreateStep = useEditorStore((state) => state.setCreateStep)
  const fields = garmentStructural({ garmentId })
  const shapeSpec = useShapeSpec()
  const patternable = usePatternAvailable()
  const inPattern = useEditorStore((state) => Boolean(state.document.pattern))

  // Sewn from its own pattern pieces, its shape is theirs: no sliders, and where to change it.
  if (inPattern) {
    return (
      <aside className={railFrameClass()} data-testid="cut-in-pattern">
        <p className={chromeKickerClass()}>{HOUSE_COPY.cut}</p>
        <p className={chromeMutedClass()}>This design’s shape comes from its sewing pattern.</p>
        {SEWING ? (
          <button
            type="button"
            className="inline-flex min-h-11 items-center self-start font-body text-sm font-medium text-flv-ink underline underline-offset-4 hover:text-flv-accent"
            onClick={() => openRailEntry({ id: 'sewing' })}
          >
            Open Sewing pattern &amp; pockets
          </button>
        ) : null}
      </aside>
    )
  }

  // A model with a shape map gets sliders in place of the crew/v, crop/long toggles.
  if (shapeSpec) {
    return <ShapeRail key={garmentId ?? ''} spec={shapeSpec} />
  }

  // A garment with pattern pieces but no sliders has no cut to change here.
  if (fields.length === 0 && patternable) {
    return null
  }

  if (fields.length === 0) {
    return (
      <aside className={emptyStepClass()}>
        <p className={chromeKickerClass()}>{FLV_COPY.fitEmptyTitle}</p>
        <p className={chromeMutedClass()}>{FLV_COPY.fitEmptyLead}</p>
        <button
          type="button"
          onClick={() => {
            setCreateStep({
              createStep: nextCreateStep({ step: createStep }),
            })
          }}
          className="flv-cta inline-flex min-h-11 items-center justify-center px-4 font-body text-sm font-medium"
        >
          {HOUSE_COPY.skip} →
        </button>
      </aside>
    )
  }

  return (
    <aside className={railFrameClass()}>
      <p className={chromeKickerClass()}>{HOUSE_COPY.cut}</p>
      <div className="flex flex-wrap items-center gap-3">
        {fields.map((field) => {
          const selected =
            field.id === 'neck'
              ? (structural.neck ?? 'crew')
              : field.id === 'hem'
                ? (structural.hem ?? 'long')
                : (structural.sleeve ?? 'short')

          return (
            <nav key={field.id} aria-label={field.label} className="flex gap-2">
              {field.options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={selected === option.id}
                  onClick={() => {
                    setStructural({
                      structural: { [field.id]: option.id },
                    })
                  }}
                  className={choiceClass({ selected: selected === option.id })}
                >
                  {option.label}
                </button>
              ))}
            </nav>
          )
        })}
      </div>
    </aside>
  )
}
