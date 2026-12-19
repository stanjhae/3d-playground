import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'

import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import { getGarment } from '../../lib/garments'
import { patternTemplateFor } from '../../lib/pattern/templates'
import { carryTrims, droppedTrimsText } from '../../lib/sketch/carry-trims'
import { sketchFromPattern } from '../../lib/sketch/from-pattern'
import { type Sketch, emptySketch } from '../../lib/sketch/sketch'
import { SKETCH_STAGE } from '../../lib/sketch/stage'
import { DRAFT_SKETCH, loadSketch, saveSketch } from '../../lib/sketch/store'
import { garmentOfTemplate } from '../../lib/template-manifest'
import { chromeKickerClass, chromeMutedClass } from '../../lib/studio-chrome'
import { takeGarmentAction, useGarmentAction } from '../../lib/garment-actions'
import SketchStudio, { type MadeSketch } from './SketchStudio'
import { createSketchedDesign } from './create-design'

/** The sketch to open with: this design's own, else its pattern (or its template's) drawn back, else a blank figure. */
function startingSketch({ designId }: { designId: string | null }): Sketch {
  const stored = loadSketch({ designId: designId ?? DRAFT_SKETCH })

  if (stored && stored.points.length > 0) {
    return stored
  }

  const document = getCanonicalDocument()
  const pattern =
    document.pattern ?? patternTemplateFor({ templateId: document.template.id, templateVersion: document.template.version })?.pattern ?? null
  return (pattern ? sketchFromPattern({ pattern }) : null) ?? emptySketch()
}

/**
 * The Garment step's way back to the drawing: "Edit the sketch" opens the
 * design's sketch (or its pattern drawn back onto the figure); "Make it 3D"
 * re-cuts this design's pattern as one undoable edit, and it drapes again.
 * A sketch the garment can't carry (a dress drawn over a T-shirt) opens as
 * a new design instead.
 */
export default function SketchRailEntry() {
  const designId = useEditorStore((state) => state.cloud?.designId ?? null)
  const setPattern = useEditorStore((state) => state.setPattern)
  const hasSketch = useEditorStore((state) => state.revision >= 0 && Boolean(loadSketch({ designId: state.cloud?.designId ?? DRAFT_SKETCH })))
  const [open, setOpen] = useState<{ initial: Sketch; current: { id: string; version: number; garment: string } } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const navigate = useNavigate()
  const keepDraft = useCallback((sketch: Sketch) => saveSketch({ designId: designId ?? DRAFT_SKETCH, sketch }), [designId])
  const sectionRef = useRef<HTMLElement | null>(null)

  const openSketch = useCallback(() => {
    const { template } = getCanonicalDocument()
    const garment = getGarment({ garmentId: garmentOfTemplate({ id: template.id, version: template.version }) }).label.toLowerCase()
    setNotice(null)
    setOpen({ initial: startingSketch({ designId }), current: { id: template.id, version: template.version, garment } })
  }, [designId])

  // Edit sketch under the garment (`GarmentActions`) opens it from here.
  const pending = useGarmentAction((state) => state.pending)
  useEffect(() => {
    if (pending === 'sketch' && takeGarmentAction({ action: 'sketch' })) {
      sectionRef.current?.scrollIntoView({ block: 'nearest' })
      openSketch()
    }
  }, [openSketch, pending])

  const make = async (made: MadeSketch) => {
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
    setNotice(droppedTrimsText(carried.dropped))
    setOpen(null)
    return null
  }

  return (
    <section ref={sectionRef} className="flex flex-col gap-1 border-b border-flv-line pb-3" data-testid="sketch-entry">
      <p className={chromeKickerClass()}>Sketch ({SKETCH_STAGE.toLowerCase()})</p>
      <p className={chromeMutedClass()}>
        {hasSketch ? 'Change the drawing this garment was made from, and it drapes again.' : 'Draw this garment’s outline your way; the pattern is cut and draped for you.'}
      </p>
      <button
        type="button"
        className="inline-flex min-h-11 items-center justify-center self-start border border-flv-line bg-white px-3 font-body text-sm font-medium text-flv-ink hover:border-flv-ink"
        onClick={openSketch}
      >
        {hasSketch ? 'Edit the sketch' : 'Draw it as a sketch'}
      </button>
      {notice ? (
        <p role="status" className={chromeMutedClass()} data-testid="sketch-trims-dropped">
          {notice}
        </p>
      ) : null}
      {open ? <SketchStudio initial={open.initial} current={open.current} design={getCanonicalDocument()} onMake={make} onDraft={keepDraft} onClose={() => setOpen(null)} /> : null}
    </section>
  )
}
