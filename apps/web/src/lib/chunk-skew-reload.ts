/**
 * A tab left open across a deploy still runs the old build, whose code
 * chunks are gone: their hashed URLs now answer 404 with an HTML page, and
 * Vite fires `vite:preloadError` for each import of one. Only a reload
 * brings the new build, so this reloads, once per session, but only when
 * that is what happened: the browser is online and the chunk really is
 * missing. Offline, or on a flaky connection, the chunk still exists and a
 * reload would only lose the page: then the panel's own boundary shows
 * "Couldn't load this tool. Retry" and retries once back online
 * (`ToolBoundary`, beta audit P1-1).
 *
 * The event is never cancelled: the failed import still throws, so the
 * panel shows its Retry until the reload (if any) happens.
 */

const KEY = 'flv:chunk-skew-reload'

type SessionStore = Pick<Storage, 'getItem' | 'setItem'>
type Fetch = (url: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'headers'>>

/** The chunk's URL, where the browser names it (Chromium, Firefox, Vite's CSS preload); Safari doesn't. */
export function failedChunkUrl(error: unknown) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const match = /(?:dynamically imported module|Unable to preload CSS for):?\s+(\S+)/i.exec(message)
  return match?.[1] ?? null
}

/** True when the chunk is gone from the server (404, or the site's HTML in its place). */
export async function chunkIsGone({ url, fetch }: { url: string; fetch: Fetch }) {
  try {
    const response = await fetch(url, { method: 'HEAD', cache: 'no-store' })
    return response.status === 404 || (response.headers.get('content-type') ?? '').includes('text/html')
  } catch {
    // No answer at all: a network problem, not a deploy.
    return false
  }
}

/** Whether this session may still reload for a stale build; records it when it says yes. */
export function claimReload({ storage }: { storage: () => SessionStore }) {
  try {
    const store = storage()

    if (store.getItem(KEY)) {
      return false
    }

    store.setItem(KEY, String(Date.now()))
    return true
  } catch {
    // Storage blocked: without a guard, never reload (a loop is worse than a Retry).
    return false
  }
}

export function installChunkSkewReload({
  target,
  online,
  fetch,
  storage,
  reload,
}: {
  target: Pick<Window, 'addEventListener'>
  online: () => boolean
  fetch: Fetch
  /** Read lazily: `window.sessionStorage` itself can throw (blocked storage). */
  storage: () => SessionStore
  reload: () => void
}) {
  let checking = false

  target.addEventListener('vite:preloadError', (event) => {
    const url = failedChunkUrl((event as Event & { payload?: unknown }).payload)

    if (!url || checking || !online()) {
      return
    }

    checking = true
    void chunkIsGone({ url, fetch }).then((gone) => {
      checking = false

      if (gone && claimReload({ storage })) {
        reload()
      }
    })
  })
}
