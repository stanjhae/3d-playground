import { useNavigate } from '@tanstack/react-router'
import { useCallback, useMemo, useState } from 'react'

import { useSessionStore } from '../../lib/auth/session-store'
import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import { getGarment } from '../../lib/garments'
import { patternTemplateFor } from '../../lib/pattern/templates'
import { carryTrims, droppedTrimsText } from '../../lib/sketch/carry-trims'
import { sketchFromPattern } from '../../lib/sketch/from-pattern'
import type { SketchHistory } from '../../lib/sketch/history'
import { interpretSketch } from '../../lib/sketch/interpret'
import { type Sketch, emptySketch } from '../../lib/sketch/sketch'
import { DRAFT_SKETCH, loadSketch, removeSketch, saveSketch } from '../../lib/sketch/store'
import { garmentOfTemplate } from '../../lib/template-manifest'
import type { MadeSketch, SketchCurrent } from './SketchEditor'
import { createSketchedDesign } from './create-design'

/**
 * Redrawing the open design, for both places that do it: the Edit sketch
 * step (`SketchStep`, the panel layout) and the Garment step's button
 * (`SketchRailEntry`, the dialog).
 */

/** Drawings changed this visit, with their undo steps, so leaving the step and coming back loses neither. */
const kept = new Map<string, SketchHistory>()
/** Designs made from a draft while it was open (`attachCloud`): they go on under the draft's key. */
const adopted = new Map<string, string>()
let drafts = 0

/** One drawing's key: the design's id, or the open draft on its garment. */
function slotOf({ designId, templateId }: { designId: string | null; templateId: string }) {
  return designId ? (adopted.get(designId) ?? designId) : `draft#${drafts}:${templateId}`
}

// A draft becomes a design on its first change (`design-start.ts`), which can
// be "Make it 3D" here: the document stays and only the id arrives, so the
// drawing goes with it. Opening another design changes the document.
useEditorStore.subscribe((state, previous) => {
  if (!previous.cloud && state.cloud && state.document === previous.document) {
    const slot = slotOf({ designId: null, templateId: getCanonicalDocument().template.id })
    const history = kept.get(slot)
    adopted.set(state.cloud.designId, slot)
    drafts += 1

    if (history) {
      saveSketch({ designId: state.cloud.designId, sketch: history.present })
      removeSketch({ designId: DRAFT_SKETCH })
    }
  } else if (!state.cloud && state.revision !== previous.revision && state.undoCount === 0 && state.redoCount === 0) {
    // Another draft was started (a document with no history): it has no drawing yet.
    drafts += 1
  }
})

/**
 * The design's own sketch kept in this browser. Before a design is saved
 * there is one key for them all (`DRAFT_SKETCH`): a guest's reload opens the
 * same draft, so it is theirs if it is this garment's; signed in, an unsaved
 * draft always starts blank, so what is there belongs to an earlier one.
 */
function storedSketch({ designId, current }: { designId: string | null; current: { id: string; version: number } }): Sketch | null {
  if (!designId && useSessionStore.getState().status === 'signed-in') {
    return null
  }

  const stored = loadSketch({ designId: designId ?? DRAFT_SKETCH })

  if (!stored || stored.points.length === 0) {
    return null
  }

  const read = designId ? null : interpretSketch({ sketch: stored, current })
  return read?.ok && read.template.id !== current.id ? null : stored
}

/** The sketch to open with: this design's own, else its pattern (or its template's) drawn back, else a blank figure. */
function startingSketch({ designId }: { designId: string | null }): Sketch {
  const document = getCanonicalDocument()
  const current = { id: document.template.id, version: document.template.version }
  const stored = storedSketch({ designId, current })

  if (stored) {
    return stored
  }

  const pattern = document.pattern ?? patternTemplateFor({ templateId: current.id, templateVersion: current.version })?.pattern ?? null
  const drawn = pattern ? sketchFromPattern({ pattern }) : null
  // A garment that can't be drawn back soundly (a hood over its body) starts blank, not on a fault nobody drew.
  return drawn && interpretSketch({ sketch: drawn, current }).ok ? drawn : emptySketch()
}

export function useRedraw() {
  const designId = useEditorStore((state) => state.cloud?.designId ?? null)
  const revision = useEditorStore((state) => state.revision)
  const setPattern = useEditorStore((state) => state.setPattern)
  const navigate = useNavigate()
  const [notice, setNotice] = useState<string | null>(null)
  // The store's document is read through its getter; `revision` says when it changed.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  const design = useMemo(() => getCanonicalDocument(), [designId, revision])
  const { id, version } = design.template
  const slot = slotOf({ designId, templateId: id })
  const current = useMemo<SketchCurrent>(
    () => ({ id, version, garment: getGarment({ garmentId: garmentOfTemplate({ id, version }) }).label.toLowerCase() }),
    [id, version],
  )

  const open = useCallback(() => {
    const history = kept.get(slot)
    return { initial: history?.present ?? startingSketch({ designId }), history }
  }, [designId, slot])

  const keepDraft = useCallback(
    (sketch: Sketch, history: SketchHistory) => {
      kept.set(slot, history)
      saveSketch({ designId: designId ?? DRAFT_SKETCH, sketch })
    },
    [designId, slot],
  )

  /** Null when it is made (in place, `inPlace`, or as a new design it goes to), else why not. */
  const make = async (made: MadeSketch, { inPlace }: { inPlace: (dropped: string | null) => void }) => {
    const { template, pattern } = getCanonicalDocument()

    if (made.result.template.id !== template.id || made.result.template.version !== template.version) {
      const created = await createSketchedDesign({ made })

      if (!created.ok) {
        return created.message
      }

      void navigate({ to: '/create', search: { cloud: created.designId, step: 'select' } })
      return null
    }

    // Pockets, buttons and the collar stay on where the new outline still holds them.
    const carried = carryTrims({ from: pattern ?? null, to: made.result.pattern })
    const same = JSON.stringify(pattern) === JSON.stringify(carried.pattern)

    if (!same && !setPattern({ pattern: carried.pattern })) {
      return 'That pattern couldn’t be put on this design. Try again, or start from an example.'
    }

    saveSketch({ designId: designId ?? DRAFT_SKETCH, sketch: made.sketch })
    inPlace(droppedTrimsText(carried.dropped))
    return null
  }

  return { slot, design, current, notice, setNotice, open, keepDraft, make }
}
