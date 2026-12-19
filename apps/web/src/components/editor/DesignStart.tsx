import { useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'

import { useSessionStore } from '../../lib/auth/session-store'
import { adoptDesignStart, currentStep, draftHasWork, useDesignStart } from '../../lib/design-start'
import { useEditorStore } from '../../lib/editor-store'
import { panelTitleClass } from '../../lib/studio-chrome'
import { buttonClass } from '../ui/Button'

/**
 * A garment tile's fresh start, signed in (`design-start.ts`): watches the
 * draft and makes the cloud design on its first real change, then puts the
 * new design in the address. Says so if that fails (the 20-design cap, the
 * network); the draft stays and the next change tries again.
 */
export function DesignStart({ fresh }: { fresh: boolean }) {
  const signedIn = useSessionStore((state) => state.status === 'signed-in')
  const failure = useDesignStart((state) => (state.status === 'failed' ? state.message : null))
  const navigate = useNavigate()

  useEffect(() => {
    if (!fresh || !signedIn) {
      return
    }

    let gone = false
    const check = () => {
      const start = useDesignStart.getState()

      if (start.status === 'creating' || start.blocked || !draftHasWork()) {
        return
      }

      void adoptDesignStart().then((result) => {
        if (result.ok && !gone) {
          void navigate({ to: '/create', search: { cloud: result.designId, step: currentStep() }, replace: true })
        }
      })
    }

    check()
    const stop = useEditorStore.subscribe((state, previous) => {
      if (state.revision !== previous.revision) {
        check()
      }
    })

    return () => {
      gone = true
      stop()
    }
  }, [fresh, navigate, signedIn])

  if (!fresh || !failure) {
    return null
  }

  return (
    <p role="alert" data-design-start-failed className="rounded-lg bg-flv-soft px-3 py-2 font-body text-sm text-flv-ink">
      {failure}
    </p>
  )
}

/**
 * Publish on a fresh draft with nothing on it yet, signed in: there is no
 * design to publish until it is saved, which happens on the first change.
 * Saving it as it is (a plain garment) is one press here.
 */
export function DraftPublish() {
  const navigate = useNavigate()
  const creating = useDesignStart((state) => state.status === 'creating')
  const failure = useDesignStart((state) => (state.status === 'failed' ? state.message : null))

  return (
    <section aria-label="Publish" className="flv-panel flex w-full flex-col gap-3 p-3" data-testid="draft-publish">
      <h2 className={panelTitleClass()}>Publish</h2>
      <p className="font-body text-sm text-flv-ink">
        This design is saved to your account from its first change. Add something to it, or save it as it is to publish it.
      </p>
      <button
        type="button"
        disabled={creating}
        className={buttonClass({ wide: true })}
        onClick={() => {
          void adoptDesignStart().then((result) => {
            if (result.ok) {
              void navigate({ to: '/create', search: { cloud: result.designId, step: 'share' }, replace: true })
            }
          })
        }}
      >
        {creating ? 'Saving…' : 'Save to my designs'}
      </button>
      {failure ? (
        <p role="alert" className="font-body text-sm text-flv-muted">
          {failure}
        </p>
      ) : null}
    </section>
  )
}
