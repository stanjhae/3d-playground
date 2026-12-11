import { type ReactNode, useEffect, useId, useRef } from 'react'

import { buttonClass } from './Button'

/**
 * A modal question before an action that can't be quietly taken back
 * (unpublishing kills the public link at once). The safe choice has focus;
 * Escape and the safe choice both cancel.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  busyLabel,
  cancelLabel = 'Cancel',
  busy = false,
  tone = 'danger',
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  busyLabel?: string
  cancelLabel?: string
  busy?: boolean
  /**
   * `danger` (red) for what destroys or unpublishes; `plain` for a yes that
   * harms nothing ("I own it or may use it"), which red made look risky.
   */
  tone?: 'danger' | 'plain'
  onConfirm: () => void
  onCancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const node = dialog.current

    if (!node) {
      return
    }

    if (open && !node.open) {
      node.showModal()
    } else if (!open && node.open) {
      node.close()
    }
  }, [open])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto max-w-md rounded-2xl border border-flv-line bg-white p-6 text-flv-ink shadow-[var(--shadow-flv)] backdrop:bg-black/40"
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
    >
      {open ? (
        <>
          <h2 id={titleId} className="font-display text-2xl [overflow-wrap:anywhere]">
            {title}
          </h2>
          <div className="mt-2 font-body text-sm text-flv-muted">{children}</div>
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button type="button" className={buttonClass({ variant: 'secondary' })} onClick={onCancel} autoFocus>
              {cancelLabel}
            </button>
            <button
              type="button"
              className={buttonClass(tone === 'danger' ? { variant: 'danger' } : undefined)}
              disabled={busy}
              onClick={onConfirm}
            >
              {busy && busyLabel ? busyLabel : confirmLabel}
            </button>
          </div>
        </>
      ) : null}
    </dialog>
  )
}
