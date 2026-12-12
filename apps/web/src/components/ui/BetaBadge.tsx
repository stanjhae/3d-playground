import { cn } from '../../lib/cn'

/** Said on the badge's tip and on the Garment step of a saved design (client photo 4, 11 Dec). */
export const BETA_NOTE = 'Beta: still in development. Garments, tools and saved designs may change as we build.'

/**
 * A small "Beta" beside the way out of the studio (client photo 4): the
 * editor is still being built. Orange words in the readable shade
 * (`flv-flare-ink`, 4.9:1 on soft). The tip says what it means; a reader
 * hears it as part of the badge.
 */
export function BetaBadge({ className }: { className?: string }) {
  return (
    <span
      data-beta-badge
      data-tip={BETA_NOTE}
      className={cn(
        'inline-flex shrink-0 items-center rounded-full bg-flv-soft px-2 py-0.5 font-body text-[0.65rem] font-semibold tracking-[0.1em] text-flv-flare-ink uppercase',
        className,
      )}
    >
      Beta<span className="sr-only">: still in development</span>
    </span>
  )
}
