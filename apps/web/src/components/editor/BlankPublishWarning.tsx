import { useId } from 'react'

import type { PublicationAudience } from '../../lib/flp-api/contract'

const BLANK_PUBLISH_COPY = {
  heading: 'This has nothing on it yet',
  detail: 'It would publish as plain cloth, with no words, images, prints or drawing.',
  confirm: 'Publish it with nothing on it',
  /**
   * Into Vote and Ranking it says where it goes: a plain garment stood at #1
   * in Ranking on beta, among a handful of designs (beta audit, 10 Dec).
   */
  public: {
    detail: 'It would go into Vote and Ranking as plain cloth, with no words, images, prints or drawing.',
    confirm: 'Put it in Vote with nothing on it',
  },
} as const

/**
 * A blank garment can still be published, but only on purpose (audit): the
 * warning and a deliberate tick stand between it and the Publish button.
 * `audience` 'public' words it for Vote and Ranking; the tick is the same.
 */
export function BlankPublishWarning({
  confirmed,
  onConfirmedChange,
  disabled = false,
  audience,
}: {
  confirmed: boolean
  onConfirmedChange: ({ confirmed }: { confirmed: boolean }) => void
  disabled?: boolean
  audience?: PublicationAudience
}) {
  const detailId = useId()
  const toVote = audience === 'public'

  return (
    <div className="flex w-full flex-col gap-1 rounded-xl border border-flv-accent p-3 font-body text-sm" data-testid="blank-publish-warning">
      <p className="font-medium text-flv-accent">{BLANK_PUBLISH_COPY.heading}</p>
      <p id={detailId} className="text-xs text-flv-muted">
        {toVote ? BLANK_PUBLISH_COPY.public.detail : BLANK_PUBLISH_COPY.detail}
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
        <span>{toVote ? BLANK_PUBLISH_COPY.public.confirm : BLANK_PUBLISH_COPY.confirm}</span>
      </label>
    </div>
  )
}
