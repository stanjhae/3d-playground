/**
 * Errors that mean a file didn't arrive (offline, a flaky connection, or a
 * deploy that replaced a code chunk's hash), as opposed to a bug or a
 * device that can't draw. These are worth a Retry; the others aren't.
 */

/** What each browser says when `import()` of a code chunk fails, and Vite's CSS preload. */
const CHUNK_FAILED = [
  /Failed to fetch dynamically imported module/i, // Chromium
  /error loading dynamically imported module/i, // Firefox
  /Importing a module script failed/i, // Safari
  /Unable to preload CSS/i, // Vite's preload helper
]

/** A fetch that never got a response: offline, DNS, a dropped connection. */
const NETWORK_FAILED = [/^Failed to fetch$/i, /NetworkError/i, /^Load failed$/i, /network error/i]

/** React Three Fiber's `useLoader` (so `useGLTF`): "Could not load <url>: <why>". */
const ASSET_FAILED = /^Could not load (\S+?):\s/

function messageOf(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }

  return typeof error === 'string' ? error : ''
}

/** A code-split chunk that failed to load. */
export function isChunkLoadError(error: unknown) {
  const message = messageOf(error)
  return CHUNK_FAILED.some((pattern) => pattern.test(message))
}

/**
 * Any failure to fetch what the page needed: a code chunk, a model or
 * texture through `useLoader`, or a bare network error.
 */
export function isLoadError(error: unknown) {
  const message = messageOf(error)

  return (
    isChunkLoadError(error) ||
    ASSET_FAILED.test(message) ||
    NETWORK_FAILED.some((pattern) => pattern.test(message))
  )
}

/** The URL a `useLoader` failure names, so its cached failure can be cleared before a retry. */
export function failedAssetUrl(error: unknown) {
  return ASSET_FAILED.exec(messageOf(error))?.[1] ?? null
}
