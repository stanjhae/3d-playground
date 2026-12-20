import { useCallback, useEffect, useRef, useState } from 'react'

import { useEditorStore } from '../../lib/editor-store'
import { takeGarmentAction, useGarmentAction } from '../../lib/garment-actions'
import { SKETCH_STAGE } from '../../lib/sketch/stage'
import { DRAFT_SKETCH, loadSketch } from '../../lib/sketch/store'
import { chromeKickerClass, chromeMutedClass } from '../../lib/studio-chrome'
import SketchStudio from './SketchStudio'
import { useRedraw } from './use-redraw'

/**
 * The Garment step's way back to the drawing: "Edit the sketch" opens the
 * design's sketch (or its pattern drawn back onto the figure); "Make it 3D"
 * re-cuts this design's pattern as one undoable edit, and it drapes again.
 * A sketch the garment can't carry (a dress drawn over a T-shirt) opens as
 * a new design instead.
 */
export default function SketchRailEntry() {
  const hasSketch = useEditorStore((state) => state.revision >= 0 && Boolean(loadSketch({ designId: state.cloud?.designId ?? DRAFT_SKETCH })))
  const { design, current, notice, setNotice, open: startSketch, keepDraft, make } = useRedraw()
  const [open, setOpen] = useState<ReturnType<typeof startSketch> | null>(null)
  const sectionRef = useRef<HTMLElement | null>(null)

  const openSketch = useCallback(() => {
    setNotice(null)
    setOpen(startSketch())
  }, [setNotice, startSketch])

  // Edit sketch under the garment (`GarmentActions`) opens it from here.
  const pending = useGarmentAction((state) => state.pending)
  useEffect(() => {
    if (pending === 'sketch' && takeGarmentAction({ action: 'sketch' })) {
      sectionRef.current?.scrollIntoView({ block: 'nearest' })
      openSketch()
    }
  }, [openSketch, pending])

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
      {open ? (
        <SketchStudio
          initial={open.initial}
          history={open.history}
          current={current}
          design={design}
          onMake={(made) =>
            make(made, {
              inPlace: (dropped) => {
                setNotice(dropped)
                setOpen(null)
              },
            })
          }
          onDraft={keepDraft}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  )
}
