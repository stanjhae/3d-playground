import { ArrowLeftRight, Copy, Trash2, X } from 'lucide-react'

import { useEditorStore } from '../../lib/editor-store'
import { HOUSE_COPY } from '../../lib/house-copy'
import { announce } from '../../lib/studio-announcer'
import { STUDIO_SHORTCUT } from '../../lib/studio-keys'
import { type TrimEdit, newTrimId, trimKindOf, trimName } from '../../lib/trims/garment-trims'
import { panelLabelOf, panelScaleOf } from './trim-scale'

/** A copy lands this far down and across from its original, in millimetres. */
const DUPLICATE_OFFSET_MM = 20

/** The other sleeve for a sleeve; a front or back keeps its side, reversed. */
function mirrorPanel(panel: string) {
  return panel === 'left' ? 'right' : panel === 'right' ? 'left' : null
}

/**
 * The fixed selection bar's actions for a picked pocket or button (Trims
 * tool): Remove, Duplicate, Mirror to the other side and Deselect, each one
 * undo step. `SelectionActions` holds them in its bar when a trim, not a
 * mark, is picked.
 */
export function TrimActions({ trimId, actionClass }: { trimId: string; actionClass: () => string }) {
  const trims = useEditorStore((state) => state.document.trims)
  const store = useEditorStore.getState
  const entry = [...(trims?.pockets ?? []), ...(trims?.buttons ?? [])].find((each) => each.id === trimId)

  if (!entry) {
    return null
  }

  const name = trimName({ trims, id: trimId })
  const kind = trimKindOf({ trims, id: trimId })
  const scale = panelScaleOf({ panel: entry.panel })
  const run = (edit: TrimEdit, message: string) => {
    const result = store().editGarmentTrims({ edit })
    announce({ message: result.ok ? message : result.reason })
  }
  const fresh = () => newTrimId({ trims, kind: kind === 'button' ? 'button' : 'pocket' })
  const other = mirrorPanel(entry.panel)

  return (
    <>
      <button
        type="button"
        aria-label={`Remove ${name}`}
        data-tip={HOUSE_COPY.removeItem}
        data-shortcut={STUDIO_SHORTCUT.remove}
        className={actionClass()}
        onClick={() => {
          run({ type: 'remove', id: trimId }, `${name} removed. Undo brings it back.`)
          store().selectTrim({ trimId: null })
        }}
      >
        <Trash2 aria-hidden className="size-4" />
      </button>
      <button
        type="button"
        aria-label={`Duplicate ${name}`}
        data-tip={HOUSE_COPY.duplicateItem}
        className={actionClass()}
        onClick={() => {
          run(
            { type: 'duplicate', id: trimId, newId: fresh(), dx: DUPLICATE_OFFSET_MM / scale.mmX, dy: -DUPLICATE_OFFSET_MM / scale.mmY, scale },
            `${name} duplicated.`,
          )
        }}
      >
        <Copy aria-hidden className="size-4" />
      </button>
      <button
        type="button"
        aria-label={`Mirror ${name} to the other side`}
        data-tip="Mirror to the other side"
        className={actionClass()}
        onClick={() => {
          run(
            { type: 'mirror', id: trimId, newId: fresh(), panel: other, scale: other ? panelScaleOf({ panel: other }) : scale },
            `${name} mirrored${other ? ` onto ${panelLabelOf({ panel: other })}` : ''}.`,
          )
        }}
      >
        <ArrowLeftRight aria-hidden className="size-4" />
      </button>
      <button type="button" aria-label="Deselect" data-tip="Deselect" data-shortcut="Esc" className={actionClass()} onClick={() => store().selectTrim({ trimId: null })}>
        <X aria-hidden className="size-4" />
      </button>
    </>
  )
}
