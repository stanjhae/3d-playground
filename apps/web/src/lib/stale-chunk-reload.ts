/**
 * After a deploy, a tab still running the old build asks for code-split
 * chunks that no longer exist, and Vite fires `vite:preloadError`. One
 * reload fetches the new build. The time of that reload is kept in session
 * storage, so a chunk that is really missing (or storage that can't be
 * read) lets the error through instead of reloading again and again.
 */

const KEY = 'flv:stale-chunk-reload'
/** At most one reload in this long. */
export const STALE_CHUNK_RELOAD_WINDOW_MS = 60_000

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

/** Whether to reload now; records the reload when it says yes. */
export function claimStaleChunkReload({ storage, now }: { storage: Storage; now: number }) {
  try {
    const last = Number(storage.getItem(KEY))

    if (last && now - last < STALE_CHUNK_RELOAD_WINDOW_MS) {
      return false
    }

    storage.setItem(KEY, String(now))
    return true
  } catch {
    return false
  }
}

export function installStaleChunkReload({
  target,
  storage,
  reload,
  now = () => Date.now(),
}: {
  target: Pick<Window, 'addEventListener'>
  /** Read lazily: `window.sessionStorage` itself can throw (blocked storage). */
  storage: () => Storage
  reload: () => void
  now?: () => number
}) {
  target.addEventListener('vite:preloadError', (event) => {
    let store: Storage

    try {
      store = storage()
    } catch {
      return
    }

    if (claimStaleChunkReload({ storage: store, now: now() })) {
      // The failed import is not thrown: the page is going away.
      event.preventDefault()
      reload()
    }
  })
}
