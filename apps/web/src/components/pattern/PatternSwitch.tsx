import { useEffect, useRef, useState } from 'react'

import { useEditorStore, usePatternFit } from '../../lib/editor-store'
import { chromeKickerClass, chromeMutedClass, chromeTextClass, railFrameClass } from '../../lib/studio-chrome'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { takeGarmentAction, useGarmentAction } from '../../lib/garment-actions'

/**
 * Pattern on the Garment step: draw the garment's real pieces in 2D
 * and the 3D garment is sewn and draped from them. Off by default; turning
 * it off asks first, since pattern edits are dropped. On a garment whose
 * pieces are simpler than its model, turning it on asks first too, since
 * the garment is rebuilt from them and its shape changes.
 *
 * It sits in a card like the rest of the panel, and asks in the studio's
 * own dialog rather than the browser's (MVP pass, 8 Dec).
 */
export function PatternSwitch() {
  const on = useEditorStore((state) => Boolean(state.document.pattern))
  const enablePattern = useEditorStore((state) => state.enablePattern)
  const disablePattern = useEditorStore((state) => state.disablePattern)
  const simplified = usePatternFit() === 'simplified'
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<'on' | 'off' | null>(null)

  const sectionRef = useRef<HTMLElement | null>(null)
  const switchRef = useRef<HTMLInputElement | null>(null)

  async function turnOn() {
    setBusy(true)
    await enablePattern()
    setBusy(false)
  }

  // Pattern under the garment (`GarmentActions`): turned on as this switch
  // would (asking first where the garment is rebuilt), and shown.
  const pending = useGarmentAction((state) => state.pending)
  useEffect(() => {
    if (pending !== 'pattern' || !takeGarmentAction({ action: 'pattern' })) {
      return
    }

    sectionRef.current?.scrollIntoView({ block: 'start' })
    switchRef.current?.focus({ preventScroll: true })

    if (on) {
      return
    }

    if (simplified) {
      setAsking('on')
      return
    }

    setBusy(true)
    void enablePattern().then(() => setBusy(false))
  }, [enablePattern, on, pending, simplified])

  return (
    <section ref={sectionRef} className={railFrameClass()} data-testid="pattern-switch">
      <label className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 ${chromeTextClass()}`}>
        <span className="flex flex-col gap-1">
          <span className={chromeKickerClass()}>Pattern</span>
          <span className={chromeMutedClass()}>Reshape the garment’s real pieces; the 3D garment is sewn from them.</span>
          {simplified && !on ? (
            <span className={chromeMutedClass()} data-testid="pattern-simplified">
              This garment’s pieces are simplified, so turning Pattern on rebuilds it in a simpler shape.
            </span>
          ) : null}
        </span>
        <input
          type="checkbox"
          ref={switchRef}
          role="switch"
          aria-label="Pattern"
          checked={on}
          disabled={busy}
          onChange={(event) => {
            if (event.target.checked) {
              if (simplified) {
                setAsking('on')
                return
              }

              void turnOn()
              return
            }

            setAsking('off')
          }}
          // 24 px, the smallest tap target (WCAG 2.5.8; beta audit P2-7).
          className="size-6 shrink-0 accent-flv-accent"
        />
      </label>
      <ConfirmDialog
        open={asking === 'on'}
        title="Turn Pattern on?"
        confirmLabel="Turn it on"
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          setAsking(null)
          void turnOn()
        }}
      >
        <p>
          This garment is rebuilt from simplified pieces, so its shape changes (the cut, the hem, the neckline). You
          can undo this.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'off'}
        title="Leave Pattern mode?"
        confirmLabel="Leave Pattern"
        cancelLabel="Keep Pattern"
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          setAsking(null)
          disablePattern()
        }}
      >
        <p>Your pattern edits go, and the garment goes back to its usual shape. You can undo this.</p>
      </ConfirmDialog>
    </section>
  )
}
