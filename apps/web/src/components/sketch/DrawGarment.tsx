import { useNavigate } from '@tanstack/react-router'
import { useCallback, useState } from 'react'

import { emptySketch } from '../../lib/sketch/sketch'
import { SKETCH_STAGE } from '../../lib/sketch/stage'
import { STUDIO_SKETCH, loadSketch, saveSketch } from '../../lib/sketch/store'
import type { Sketch } from '../../lib/sketch/sketch'
import SketchStudio, { SKETCH_TITLE, type MadeSketch } from './SketchStudio'
import { createSketchedDesign } from './create-design'

/**
 * "Edit sketch (in development)" in My Studio: opens the sketch editor; "Make
 * it 3D" creates the design on the garment the sketch reads as and opens
 * it on the Garment step, where it drapes and can be designed and redrawn.
 */
export default function DrawGarment({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const keepDraft = useCallback((sketch: Sketch) => saveSketch({ designId: STUDIO_SKETCH, sketch }), [])

  const make = async (made: MadeSketch) => {
    const created = await createSketchedDesign({ made })

    if (!created.ok) {
      return created.message
    }

    saveSketch({ designId: STUDIO_SKETCH, sketch: emptySketch({ mirror: made.sketch.mirror }) })
    void navigate({ to: '/create', search: { cloud: created.designId, step: 'select' } })
    return null
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        data-testid="draw-garment-open"
        onClick={() => setOpen(true)}
        className="min-h-9 font-body text-sm text-flv-muted underline underline-offset-2 hover:text-flv-ink disabled:opacity-50"
      >
        {SKETCH_TITLE} ({SKETCH_STAGE.toLowerCase()})
      </button>
      {open ? (
        <SketchStudio
          initial={loadSketch({ designId: STUDIO_SKETCH }) ?? emptySketch()}
          onMake={make}
          onDraft={keepDraft}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}
