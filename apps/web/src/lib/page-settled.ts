import { whenStageSettles } from './stage-status'

/**
 * When the page has done what the visitor came for, so work that can wait
 * (PostHog's 126 KiB) doesn't take bandwidth or main-thread time from it
 * (beta audit P1-3: on a slow phone PostHog downloaded before the 3D
 * garment's code and model).
 */

type IdleWindow = {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number
}

/** A quiet moment on the main thread, or `timeoutMs` at the latest (Safari has no idle callback). */
export function whenIdle({ timeoutMs = 2000, win = globalThis as IdleWindow }: { timeoutMs?: number; win?: IdleWindow } = {}) {
  return new Promise<void>((resolve) => {
    if (typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(() => resolve(), { timeout: timeoutMs })
    } else {
      setTimeout(resolve, 200)
    }
  })
}

/**
 * The first page has rendered and gone quiet, and a studio stage on it has
 * shown its garment (or given up waiting, `stageTimeoutMs`).
 */
export async function whenPageSettles({
  firstRoute,
  idle = () => whenIdle(),
  stage = () => whenStageSettles({ timeoutMs: 10_000 }),
}: {
  /** Resolves when the first route has loaded (its code and data). */
  firstRoute: Promise<unknown>
  idle?: () => Promise<void>
  stage?: () => Promise<void>
}) {
  await firstRoute
  // React commits the route (and the stage marks itself) before the page goes idle.
  await idle()
  await stage()
  await idle()
}
