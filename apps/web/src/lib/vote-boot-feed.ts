import { AUTH_STORAGE_KEY } from './auth/storage-key'

/**
 * Vote's feed and top picture, asked for from the page's HTML (LCP work,
 * 15 Dec).
 *
 * The page's first-load script is about 170 KiB; on a throttled phone it
 * finishes downloading about 1.4 s in. Only then did the feed request start,
 * and only once the feed answered did the top picture (Vote's largest
 * paint) start: on beta, LCP = script + feed (0.3–2.3 s of function time) +
 * picture. `vote.html` loads a separate ~1 KiB script (`src/boot/vote-boot.ts`,
 * built by `scripts/prerender-landing.mjs`) that starts the same anonymous
 * request as the page reads signed out, and as soon as it answers, preloads the
 * first design's picture with high priority. Both now download beside the
 * big script, not after it. The app takes that response (`takeBootFeed`, in
 * `vote-feed-prefetch.ts`) instead of asking again.
 *
 * Only for a visitor: with a session stored, the feed is read with the
 * account's token (it leaves out their own designs), so the boot script
 * stays out of it. Nothing new is read or sent: it is the same public,
 * no-store request the page makes signed out, with no cookie or token.
 */

export const BOOT_FEED_KEY = '__flvVoteFeed'

/** The feed's address, as `getVoteFeed` asks for the unfiltered first page. */
export const BOOT_FEED_PATH = '/api/flp/public/feed'

export type BootFeed = { at: number; response: Promise<Response> }

type BootWindow = {
  location: { pathname: string; search: string }
  localStorage: Pick<Storage, 'getItem'>
  fetch: (input: string) => Promise<Response>
  document: Pick<Document, 'createElement' | 'head'>
}

/** Starts the feed and, once it answers, preloads its first picture. Null when it doesn't apply. */
export function startBootFeed({ win, now = Date.now() }: { win: BootWindow; now?: number }): BootFeed | null {
  if (win.location.pathname !== '/vote' || new URLSearchParams(win.location.search).get('mode') === 'compare') {
    return null
  }

  try {
    if (win.localStorage.getItem(AUTH_STORAGE_KEY)) {
      return null
    }
  } catch {
    // Storage blocked: the app reads as signed out too.
  }

  const response = win.fetch(BOOT_FEED_PATH)
  const boot = { at: now, response }
  Object.assign(win, { [BOOT_FEED_KEY]: boot })

  void response
    .then((answer) => (answer.ok ? (answer.clone().json() as Promise<unknown>) : null))
    .then((page) => {
      const image = firstPicture({ page })

      if (image) {
        const link = win.document.createElement('link')
        link.rel = 'preload'
        link.as = 'image'
        link.href = image
        link.fetchPriority = 'high'
        win.document.head.append(link)
      }
    })
    .catch(() => {
      // The app asks again, or shows its own error.
    })

  return boot
}

/** The top tile's picture: the first design's, as `VoteFeed` shows it signed out. Only one of ours. */
export function firstPicture({ page }: { page: unknown }) {
  const designs = (page as { designs?: unknown } | null)?.designs
  const image = Array.isArray(designs) ? (designs[0] as { image?: unknown } | undefined)?.image : undefined

  return typeof image === 'string' && image.startsWith('/api/flp/public/') ? image : null
}

/** The boot script's feed response, once; null when it didn't run or was already taken. */
export function takeBootFeed({ win = globalThis as object }: { win?: object } = {}): BootFeed | null {
  const holder = win as Record<string, BootFeed | undefined>
  const boot = holder[BOOT_FEED_KEY]

  if (!boot) {
    return null
  }

  delete holder[BOOT_FEED_KEY]
  return boot
}
