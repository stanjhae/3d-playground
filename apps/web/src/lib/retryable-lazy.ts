import { createElement, lazy, type ComponentProps, type ComponentType, type LazyExoticComponent } from 'react'

/**
 * Bumped by a Retry (`ToolBoundary`, the 3D canvas's notice, or coming
 * back online). A failed panel imports again only after one: React renders
 * a failed component again by itself before it gives up to the boundary,
 * and a fresh import on that render would loop instead of showing Retry.
 */
let retries = 0

export function requestLazyRetry() {
  retries += 1
}

/**
 * `React.lazy` for a panel whose chunk may fail to load (offline, or a tab
 * left open across a deploy). React keeps a lazy component's rejected
 * import for good, so a Retry would only show the same failure: after a
 * failure and a {@link requestLazyRetry}, the next render starts a fresh
 * import instead. Browsers don't keep a failed `import()` either, so the
 * second try really fetches.
 *
 * Pair it with a `ToolBoundary` (or the canvas's boundary) to show the
 * failure and offer the retry.
 */
// `any` as in React's own `lazy`: the component's props are whatever it takes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
export function retryableLazy<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  /** The retry count when the import last failed; null while it hasn't. */
  let failedAt: number | null = null
  const fresh = () =>
    lazy(() =>
      load().catch((error: unknown) => {
        failedAt = retries
        throw error
      }),
    )
  // One lazy per attempt: the first render after a failure and a retry starts the next.
  let current: LazyExoticComponent<T> = fresh()

  function Retryable(props: ComponentProps<T>) {
    if (failedAt !== null && retries > failedAt) {
      failedAt = null
      current = fresh()
    }

    return createElement(current as ComponentType<ComponentProps<T>>, props)
  }

  return Retryable
}
