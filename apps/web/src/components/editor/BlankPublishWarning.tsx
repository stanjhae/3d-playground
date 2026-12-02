import { useId } from 'react'

const BLANK_PUBLISH_COPY = {
  heading: 'This has nothing on it yet',
  detail: 'It would publish as plain cloth, with no words, images, prints or drawing.',
  confirm: 'Publish it with nothing on it',
} as const

/**
 * A blank garment can still be published, but only on purpose (audit): the
 * warning and a deliberate tick stand between it and the Publish button.
 */
export function BlankPublishWarning({
  confirmed,
  onConfirmedChange,
  disabled = false,
}: {
  confirmed: boolean
  onConfirmedChange: ({ confirmed }: { confirmed: boolean }) => void
  disabled?: boolean
}) {
  const detailId = useId()

  return (
    <div className="flex w-full flex-col gap-1 rounded-xl border border-flv-accent p-3 font-body text-sm">
      <p className="font-medium text-flv-accent">{BLANK_PUBLISH_COPY.heading}</p>
      <p id={detailId} className="text-xs text-flv-muted">
        {BLANK_PUBLISH_COPY.detail}
      </p>
      <label className="inline-flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={disabled}
          aria-describedby={detailId}
          onChange={(event) => onConfirmedChange({ confirmed: event.target.checked })}
          className="accent-[var(--color-flv-accent)]"
        />
        <span>{BLANK_PUBLISH_COPY.confirm}</span>
      </label>
    </div>
  )
}
