import { useEffect, useId, useRef, useState } from 'react'

import { useEditorStore, usePatternAvailable, usePatternFit } from '../../lib/editor-store'
import { retryableLazy } from '../../lib/retryable-lazy'
import { hasTrims } from '../../lib/trims/garment-trims'
import { announce } from '../../lib/studio-announcer'
import { chromeMutedClass, panelTitleClass, railFrameClass } from '../../lib/studio-chrome'
import { buttonClass } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { ToolSuspense } from '../ui/ToolBoundary'

const PatternEditor = retryableLazy(() => import('./PatternEditor'))

/**
 * "Edit pattern pieces" on Sewing pattern & pockets, closed until asked
 * for (client review, 17 Dec). The button puts the design in Pattern mode
 * (the garment is then sewn from its own pieces) and opens the pieces. On a
 * garment whose pieces are simpler than its model it asks first, since the
 * shape changes. Done closes the pieces and keeps every edit; going back to
 * the garment's usual shape is its own, confirmed, step.
 */
export function EditPatternPieces() {
  const on = useEditorStore((state) => Boolean(state.document.pattern))
  const enablePattern = useEditorStore((state) => state.enablePattern)
  const disablePattern = useEditorStore((state) => state.disablePattern)
  const available = usePatternAvailable()
  const simplified = usePatternFit() === 'simplified'
  // Pockets and buttons on the ready-made garment don't show on one sewn from its pieces: said before, not found out after.
  const setAside = useEditorStore((state) => hasTrims(state.document.trims))
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<'on' | 'off' | null>(null)
  const openButton = useRef<HTMLButtonElement | null>(null)
  const closing = useRef(false)
  const headingId = useId()
  const showing = open && on

  // Done was pressed and is gone: focus goes back to the button that opens the pieces.
  useEffect(() => {
    if (!showing && closing.current) {
      closing.current = false
      openButton.current?.focus()
    }
  }, [showing])

  async function start() {
    if (!on) {
      setBusy(true)
      const started = await enablePattern()
      setBusy(false)

      if (!started) {
        announce({ message: 'The pattern pieces could not open. Try again.' })
        return
      }
    }

    setOpen(true)
  }

  return (
    <section className={railFrameClass()} aria-labelledby={headingId} data-testid="edit-pattern-pieces">
      <h3 id={headingId} className={panelTitleClass()}>
        Edit pattern pieces
      </h3>
      <p className={chromeMutedClass()}>
        A sewing pattern is the set of flat cloth pieces a garment is sewn from.
        <br />
        Change a piece and the garment is cut, sewn and draped again in its new shape.
      </p>
      {!available ? (
        <p className={chromeMutedClass()}>This garment has no pattern pieces to edit yet.</p>
      ) : showing ? (
        <>
          <ToolSuspense fallback={<p className={chromeMutedClass()}>Opening the pattern…</p>}>
            <PatternEditor />
          </ToolSuspense>
          <button
            type="button"
            data-testid="pattern-done"
            className={buttonClass({ wide: true })}
            onClick={() => {
              closing.current = true
              setOpen(false)
            }}
          >
            Done
          </button>
        </>
      ) : (
        <button
          ref={openButton}
          type="button"
          aria-expanded={false}
          disabled={busy}
          className={buttonClass({ variant: 'secondary', wide: true })}
          onClick={() => {
            if (!on && (simplified || setAside)) {
              setAsking('on')
              return
            }

            void start()
          }}
        >
          {busy ? 'Opening…' : 'Edit pattern pieces'}
        </button>
      )}
      {on ? (
        <button
          type="button"
          className="inline-flex min-h-11 items-center self-start font-body text-sm text-flv-ink underline underline-offset-4 hover:text-flv-accent"
          onClick={() => setAsking('off')}
        >
          Go back to the usual shape
        </button>
      ) : null}
      <ConfirmDialog
        open={asking === 'on'}
        title="Edit the pattern pieces?"
        confirmLabel="Edit the pieces"
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          setAsking(null)
          void start()
        }}
      >
        {simplified ? <p>This garment is rebuilt from simplified pieces, so its shape changes (the cut, the hem, the neckline).</p> : null}
        {setAside ? <p>The pockets, buttons and other trims on it now are set aside. They come back when you go back to the usual shape.</p> : null}
        <p>You can undo this.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'off'}
        title="Go back to the usual shape?"
        confirmLabel="Go back"
        cancelLabel="Keep my pieces"
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          setAsking(null)
          setOpen(false)
          disablePattern()
        }}
      >
        <p>Your pattern edits go, with the pockets and buttons sewn into them. You can undo this.</p>
      </ConfirmDialog>
    </section>
  )
}
