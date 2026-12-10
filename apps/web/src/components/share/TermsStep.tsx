import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef } from 'react'

import { buttonClass } from '../ui/Button'

/**
 * The once-only terms step before a first vote, comment or pick (beginner
 * audit, 10 Dec: it read as an error, a second red button beside Vote). A
 * small panel in the flow, "Before your first vote", with the action
 * finishing what was asked: Accept and vote. Not now leaves it unasked.
 * The terms stay required (docs/decisions.md); this only changes how the
 * step looks. Focus moves to the panel's button, so a keyboard or screen
 * reader user lands on the next step.
 */
export function TermsStep({
  action,
  accept,
  busy,
  onAccept,
  onCancel,
}: {
  /** What the first time is: "vote", "comment", "pick". */
  action: string
  /** The button: "Accept and vote". */
  accept: string
  busy: boolean
  onAccept: () => void
  onCancel: () => void
}) {
  const headingId = useId()
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    button.current?.focus()
  }, [])

  return (
    <div
      role="group"
      aria-labelledby={headingId}
      data-testid="terms-step"
      className="flex w-full max-w-sm flex-col gap-2 rounded-xl border border-flv-line bg-white p-3 font-body text-sm text-flv-ink shadow-sm"
    >
      <p id={headingId} className="font-medium">
        Before your first {action}
      </p>
      <p className="text-xs text-flv-muted">
        Accept the{' '}
        <Link to="/terms" className="text-flv-ink underline underline-offset-2 hover:text-flv-accent" target="_blank">
          terms of use
        </Link>
. You only do this once.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button ref={button} type="button" disabled={busy} onClick={onAccept} className={buttonClass()}>
          {accept}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={buttonClass({ variant: 'quiet' })}>
          Not now
        </button>
      </div>
    </div>
  )
}
