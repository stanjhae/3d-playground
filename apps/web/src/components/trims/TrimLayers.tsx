import { Trash2 } from 'lucide-react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { announce } from '../../lib/studio-announcer'
import { chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { collarName, describeGarmentTrim, trimName } from '../../lib/trims/garment-trims'
import { panelLabelOf } from './trim-scale'

/**
 * Trims in the Layers list: every pocket and button (and the collar), so
 * they are found, picked and removed like the marks. Picking one opens the
 * Trims tool with it selected. Not shown for a design with a pattern, whose
 * trims live in the Pattern editor.
 */
export function TrimLayers({ headingId }: { headingId: string }) {
  const trims = useEditorStore((state) => (state.document.pattern ? undefined : state.document.trims))
  const selectedTrimId = useEditorStore((state) => state.selectedTrimId)
  const rows = [...(trims?.pockets ?? []), ...(trims?.buttons ?? [])]

  if (!trims || (rows.length === 0 && !trims.collar)) {
    return null
  }

  const groupId = `${headingId}-trims`
  const store = useEditorStore.getState

  function pick(id: string) {
    const state = store()

    if (state.designTool !== 'trims') {
      state.setDesignTool({ designTool: 'trims' })
    }

    state.selectTrim({ trimId: id })
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-garment-trim="${CSS.escape(id)}"]`)?.focus())
  }

  return (
    <section aria-labelledby={groupId} className="flex flex-col gap-1" data-testid="trim-layers">
      <h3 id={groupId} className={chromeMutedClass()}>
        Trims
      </h3>
      <ul aria-labelledby={groupId} className="flex flex-col gap-2">
        {rows.map((entry) => {
          const name = trimName({ trims, id: entry.id })

          return (
            <li key={entry.id} className="flex items-center gap-1">
              <button
                type="button"
                aria-pressed={selectedTrimId === entry.id}
                aria-label={describeGarmentTrim({ trims, id: entry.id, panelLabel: (panel) => panelLabelOf({ panel }) })}
                data-trim-layer={entry.id}
                onClick={() => pick(entry.id)}
                className={cn(
                  'flex min-h-11 flex-1 items-center gap-2 border px-2 text-left text-flv-ink',
                  selectedTrimId === entry.id ? 'border-flv-accent' : 'border-flv-line',
                  chromeTextClass(),
                )}
              >
                {name}
                <span className={chromeMutedClass()}>{panelLabelOf({ panel: entry.panel })}</span>
              </button>
              <button
                type="button"
                aria-label={`Remove ${name}`}
                data-tip="Remove"
                onClick={() => {
                  const result = store().editGarmentTrims({ edit: { type: 'remove', id: entry.id } })
                  announce({ message: result.ok ? `${name} removed. Undo brings it back.` : result.reason })

                  if (selectedTrimId === entry.id) {
                    store().selectTrim({ trimId: null })
                  }
                }}
                className="inline-flex size-11 items-center justify-center text-flv-ink hover:text-flv-accent"
              >
                <Trash2 aria-hidden className="size-4" />
              </button>
            </li>
          )
        })}
        {trims.collar ? (
          <li className={cn('flex min-h-11 items-center px-2 text-flv-ink', chromeTextClass())}>
            {collarName(trims.collar.style)}
            <span className={cn('ml-2', chromeMutedClass())}>{trims.collar.height} mm</span>
          </li>
        ) : null}
      </ul>
    </section>
  )
}
