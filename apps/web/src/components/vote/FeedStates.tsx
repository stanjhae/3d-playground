import { buttonClass } from '../ui/Button'

/**
 * Loading and failed states shared by Vote and Ranking (audit, 11 Dec). Both
 * showed a line of grey text while loading, and a failure with no way to try
 * again short of reloading the page.
 */
export function FeedLoading({ gridClass, label = 'Loading designs…' }: { gridClass: string; label?: string }) {
  return (
    <div role="status" aria-busy="true" data-testid="feed-loading">
      <span className="sr-only">{label}</span>
      <ul aria-hidden className={gridClass}>
        {Array.from({ length: 6 }, (_, index) => (
          <li key={index} className="overflow-hidden rounded-flv border border-flv-line bg-white pb-3">
            <div className="aspect-[4/5] w-full animate-pulse bg-flv-soft motion-reduce:animate-none" />
            <div className="mx-2.5 mt-3 h-5 w-2/3 animate-pulse rounded bg-flv-soft motion-reduce:animate-none" />
            <div className="mx-2.5 mt-2 h-4 w-1/3 animate-pulse rounded bg-flv-soft motion-reduce:animate-none" />
          </li>
        ))}
      </ul>
    </div>
  )
}

export function FeedFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3" data-testid="feed-failed">
      <p className="font-body text-sm text-flv-ink">{message}</p>
      <button type="button" className={buttonClass({ variant: 'secondary' })} onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}
