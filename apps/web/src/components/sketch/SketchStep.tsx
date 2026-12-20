import { useEffect, useRef, useState } from 'react'

import { useEditorStore } from '../../lib/editor-store'
import { chromeMutedClass } from '../../lib/studio-chrome'
import { useStudioMode } from '../../lib/studio-mode'
import { useStudioWide } from '../../lib/viewport'
import { SketchEditor } from './SketchEditor'
import { useRedraw } from './use-redraw'

const MADE = 'Done: your garment is cut from this sketch. Undo at the top puts the last one back.'

/** On a phone the sheet opens as tall as it goes, so the figure fits in it, and goes back on leaving unless it was dragged. */
function useTallSheet() {
  const wide = useStudioWide()

  useEffect(() => {
    if (wide) {
      return
    }

    const { sheetHeight: before, setSheetHeight } = useStudioMode.getState()
    // The create route holds it to the tallest the screen allows.
    const tall = window.innerHeight
    setSheetHeight({ height: tall })
    return () => {
      if (useStudioMode.getState().sheetHeight === tall) {
        setSheetHeight({ height: before })
      }
    }
  }, [wide])
}

function StepEditor({ redraw, labelledBy }: { redraw: ReturnType<typeof useRedraw>; labelledBy: string }) {
  const [start] = useState(redraw.open)
  const { notice, setNotice, keepDraft, make } = redraw
  const top = useRef<HTMLDivElement | null>(null)

  // The methods come first: under a guest's first-run card they would open below the screen's edge.
  useEffect(() => {
    const node = top.current
    const step = node?.closest('[data-step-slot]')

    if (node && step && node.getBoundingClientRect().top + 64 > (node.closest('[data-studio-part="tools"]')?.getBoundingClientRect().bottom ?? window.innerHeight)) {
      step.scrollIntoView({ block: 'start' })
    }
  }, [])

  return (
    <div ref={top}>
      <SketchEditor
        layout="panel"
        labelledBy={labelledBy}
        initial={start.initial}
        history={start.history}
        current={redraw.current}
        design={redraw.design}
        notice={notice}
        onDraft={(sketch, history) => {
          setNotice(null)
          keepDraft(sketch, history)
        }}
        onMake={(made) => make(made, { inPlace: (dropped) => setNotice(dropped ? `${MADE} ${dropped}` : MADE) })}
      />
    </div>
  )
}

/** The Edit sketch step's editor, in its panel: the open design's outline, redrawn in place. */
export default function SketchStep({ labelledBy }: { labelledBy: string }) {
  const redraw = useRedraw()
  const opening = useEditorStore((state) => state.openingDesignId !== null)
  useTallSheet()

  // The step can be pressed while a design opens; the outline is the opened design's.
  if (opening) {
    return <p className={chromeMutedClass()}>Opening your design…</p>
  }

  return <StepEditor key={redraw.slot} redraw={redraw} labelledBy={labelledBy} />
}
