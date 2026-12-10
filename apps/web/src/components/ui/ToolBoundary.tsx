import { Component, Suspense, type ComponentProps, type ComponentType, type ReactNode } from 'react'

import { isLoadError } from '../../lib/load-error'
import { requestLazyRetry, retryableLazy } from '../../lib/retryable-lazy'
import { chromeMutedClass } from '../../lib/studio-chrome'

export const TOOL_LOAD_COPY = {
  failed: 'Couldn’t load this tool.',
  retry: 'Retry',
} as const

type Props = {
  children: ReactNode
  /**
   * Show nothing when the chunk fails (an overlay, or inside the 3D canvas,
   * where a message has no room or no DOM); it still retries once back online.
   */
  quiet?: boolean
  /** Before a retry, with the error that failed (to forget a cached failure). */
  onRetry?: (error: unknown) => void
}

/**
 * Keeps a code-split panel's failed download to that panel (beta audit
 * P1-1): "Couldn't load this tool. Retry" in its place, and the rest of the
 * studio carries on. Without it the route's boundary replaced the whole
 * studio with "Something went wrong". Retry renders the panel again, and a
 * `retryableLazy` panel then starts a fresh import; coming back online
 * retries by itself.
 *
 * Only load failures stop here: any other error is a bug, and goes on to
 * the route's boundary as before.
 */
export class ToolBoundary extends Component<Props, { error: unknown; failed: boolean }> {
  state = { error: null as unknown, failed: false }

  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true }
  }

  componentDidMount() {
    if (this.state.failed) {
      window.addEventListener('online', this.retry)
    }
  }

  componentDidUpdate(_props: Props, previous: { failed: boolean }) {
    if (this.state.failed && !previous.failed) {
      window.addEventListener('online', this.retry)
    }
  }

  componentWillUnmount() {
    window.removeEventListener('online', this.retry)
  }

  retry = () => {
    window.removeEventListener('online', this.retry)
    this.props.onRetry?.(this.state.error)
    requestLazyRetry()
    this.setState({ error: null, failed: false })
  }

  render() {
    if (!this.state.failed) {
      return this.props.children
    }

    if (!isLoadError(this.state.error)) {
      throw this.state.error
    }

    if (this.props.quiet) {
      return null
    }

    return (
      <p role="alert" className={`flex flex-wrap items-center gap-x-2 ${chromeMutedClass()}`}>
        {TOOL_LOAD_COPY.failed}
        <button
          type="button"
          onClick={this.retry}
          className="inline-flex min-h-11 items-center font-medium text-flv-ink underline underline-offset-4 hover:text-flv-accent"
        >
          {TOOL_LOAD_COPY.retry}
        </button>
      </p>
    )
  }
}

/** `Suspense` for a code-split panel, inside a {@link ToolBoundary}. */
export function ToolSuspense({
  children,
  fallback = null,
  quiet,
  onRetry,
}: {
  children: ReactNode
  fallback?: ReactNode
  quiet?: boolean
  onRetry?: (error: unknown) => void
}) {
  return (
    <ToolBoundary quiet={quiet} onRetry={onRetry}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </ToolBoundary>
  )
}

/**
 * A code-split panel that loads itself: `retryableLazy` inside a
 * {@link ToolSuspense}, for a panel rendered where there's no boundary.
 */
// `any` as in React's own `lazy`: the panel's props are whatever it takes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
export function toolPanel<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  const Panel = retryableLazy(load)

  return function ToolPanel(props: ComponentProps<T>) {
    return (
      <ToolSuspense>
        <Panel {...props} />
      </ToolSuspense>
    )
  }
}
