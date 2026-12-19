import { useEffect, useId, useRef } from 'react'

import { SKETCH_STAGE } from '../../lib/sketch/stage'
import { chromeMutedClass } from '../../lib/studio-chrome'
import { SketchEditor, type SketchEditorProps } from './SketchEditor'

export type { MadeSketch, SketchCurrent } from './SketchEditor'

/** The name of the feature wherever it is shown (client, 18 Dec: a touch moves points, so not "Draw"). */
export const SKETCH_TITLE = 'Edit sketch'

const quietButton =
  'inline-flex min-h-11 items-center justify-center border border-flv-line bg-white px-3 font-body text-sm font-medium text-flv-ink hover:border-flv-ink disabled:opacity-40'

/**
 * "Edit sketch" (in development, `SKETCH_STAGE`) as a full-screen modal:
 * its title and Close, then the editor (`SketchEditor`), which a step or
 * panel can show on its own with `layout="panel"`. Escape or Close leaves,
 * and the drawing is kept for next time (`onDraft`).
 */
export default function SketchStudio({ onClose, ...editor }: Omit<SketchEditorProps, 'layout' | 'labelledBy'> & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const node = dialog.current

    if (node && !node.open) {
      node.showModal()
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      data-testid="sketch-studio"
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-flv-paper p-0 text-flv-ink backdrop:bg-black/40"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      {/* One scroll on a phone (title, methods, drawing, reading, Make it 3D); two columns that each fit the screen on a wide one. */}
      <div className="flex h-full flex-col overflow-y-auto lg:overflow-hidden">
        <header className="flex items-start justify-between gap-3 border-b border-flv-line px-4 py-3">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id={titleId} className="font-display text-2xl leading-none uppercase">
                {SKETCH_TITLE}
              </h2>
              <p className="border border-flv-line bg-flv-paper px-2 py-0.5 font-body text-xs font-medium text-flv-ink" data-testid="sketch-stage">
                {SKETCH_STAGE}
              </p>
            </div>
            <p className={chromeMutedClass()}>Outline the front on the figure; we cut the pattern and sew it in 3D.</p>
          </div>
          <button type="button" className={quietButton} onClick={onClose}>
            Close
          </button>
        </header>
        <div className="min-h-0 flex-1">
          <SketchEditor {...editor} layout="dialog" labelledBy={titleId} />
        </div>
      </div>
    </dialog>
  )
}
