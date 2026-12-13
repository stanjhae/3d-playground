import { whenStageSettles } from './stage-status'

/**
 * When the page has done what the visitor came for, so work that can wait
 * (PostHog's 126 KiB, Sentry's 94 KiB) doesn't take bandwidth or main-thread time from it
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

/** What `whenPicturesSettle` reads of the document. */
type PictureDocument = Pick<Document, 'querySelector' | 'querySelectorAll'>

/** A list still loading (`aria-busy`), or a picture that isn't lazy and hasn't finished. */
export function picturesLoading({ doc }: { doc: PictureDocument }) {
  if (doc.querySelector('[aria-busy="true"]')) {
    return true
  }

  return [...doc.querySelectorAll('img')].some((image) => image.getAttribute('loading') !== 'lazy' && !image.complete)
}

/**
 * Resolves once the page's first pictures are in: nothing marked busy and
 * every picture that isn't lazy finished (loaded or failed), checked every
 * `pollMs`, or after `timeoutMs` whatever happens.
 *
 * Vote's largest paint is its top picture, which only starts once the feed
 * has answered, after the route has resolved and gone idle. Sentry (91 KiB)
 * and PostHog (124 KiB) started in that gap and took the picture's bandwidth
 * on a slow phone (LCP work, 13 Dec).
 */
export function whenPicturesSettle({
  timeoutMs = 5000,
  pollMs = 100,
  doc = globalThis.document as PictureDocument | undefined,
}: { timeoutMs?: number; pollMs?: number; doc?: PictureDocument } = {}) {
  return new Promise<void>((resolve) => {
    if (!doc) {
      resolve()
      return
    }

    const started = Date.now()
    const check = () => {
      if (!picturesLoading({ doc }) || Date.now() - started >= timeoutMs) {
        resolve()
      } else {
        setTimeout(check, pollMs)
      }
    }
    check()
  })
}

/**
 * The first page has rendered and gone quiet, a studio stage on it has
 * shown its garment (or given up waiting), and its first pictures are in
 * (or given up waiting).
 */
export async function whenPageSettles({
  firstRoute,
  idle = () => whenIdle(),
  stage = () => whenStageSettles({ timeoutMs: 10_000 }),
  pictures = () => whenPicturesSettle(),
}: {
  /** Resolves when the first route has loaded (its code and data). */
  firstRoute: Promise<unknown>
  idle?: () => Promise<void>
  stage?: () => Promise<void>
  pictures?: () => Promise<void>
}) {
  await firstRoute
  // React commits the route (and the stage marks itself) before the page goes idle.
  await idle()
  await stage()
  await pictures()
  await idle()
}
