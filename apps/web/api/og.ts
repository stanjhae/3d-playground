import { withErrorReporting } from '../src/lib/error-tunnel.ts'
import {
  getStoredDesign,
  hydrateDesignsStore,
} from '../src/lib/designs-store.ts'
import { imageFromDataUrl, isSafeThumbnail } from '../src/lib/look-thumbnail.ts'
import { ogDefaultRelativePath, ogStillRelativePath } from '../src/lib/og-card.ts'
import { OG_IMAGE_PATH } from '../src/lib/landing-seo.ts'

function processCwd() {
  return (
    (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? ''
  )
}

/**
 * A file shipped with the function (`includeFiles` in vercel.json). Tried
 * beside this file first, then from the working directory: where Vercel
 * puts a monorepo app's files is not where `vite` runs it locally, and the
 * working directory alone made every card a 500 on beta (10 Dec).
 */
async function readFileBytes({ relativePath }: { relativePath: string }) {
  const { readFile } = (await import(
    // @ts-expect-error Node built-in; the OG function runs on Node
    'node:fs/promises'
  )) as { readFile: (path: string | URL) => Promise<Uint8Array> }
  const { join } = (await import(
    // @ts-expect-error Node built-in
    'node:path'
  )) as { join: (...parts: string[]) => string }

  try {
    return await readFile(new URL(`../${relativePath}`, import.meta.url))
  } catch {
    return readFile(join(processCwd(), relativePath))
  }
}

function png(bytes: Uint8Array, cacheControl: string) {
  const payload = new Uint8Array(bytes.byteLength)
  payload.set(bytes)

  return new Response(payload, {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': cacheControl },
  })
}

/**
 * The site card: from the function's files, else from the deployment's own
 * static copy, else a 404. Never a 500: a preview with no picture beats a
 * broken one (benchmark P2-4).
 */
async function siteCard({ origin }: { origin: string }) {
  try {
    return png(await readFileBytes({ relativePath: ogDefaultRelativePath() }), 'public, max-age=3600')
  } catch {
    // Not shipped with the function: the same file is a static asset.
  }

  try {
    const response = await fetch(`${origin}${OG_IMAGE_PATH}`)

    if (response.ok) {
      return png(new Uint8Array(await response.arrayBuffer()), 'public, max-age=3600')
    }
  } catch {
    // Fall through to the 404.
  }

  return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
}

async function render(request?: Request) {
  const url = new URL(request?.url ?? 'http://localhost/api/og')
  const lookId = url.searchParams.get('lookId')
  const stillPath = ogStillRelativePath({ lookId })

  if (stillPath) {
    try {
      return png(await readFileBytes({ relativePath: stillPath }), 'public, max-age=3600')
    } catch {
      // Guest looks have no house still file.
    }
  }

  if (lookId) {
    try {
      await hydrateDesignsStore()
      const design = getStoredDesign({ id: lookId })
      const thumb = design?.thumbnailDataUrl ?? ''

      if (isSafeThumbnail({ thumbnailDataUrl: thumb }) && thumb.startsWith('data:')) {
        const image = imageFromDataUrl({ dataUrl: thumb })

        if (image) {
          return new Response(image.bytes, {
            headers: {
              'Content-Type': image.type,
              'Cache-Control': 'public, max-age=300',
            },
          })
        }
      }
    } catch {
      // The legacy board can't be read: the site card stands in.
    }
  }

  return siteCard({ origin: url.origin })
}

const reported = withErrorReporting((request) => render(request))

/** Without a request (unit tests) it renders the default card. */
export function GET(request?: Request) {
  return request ? reported(request) : render()
}

export default {
  fetch(request: Request) {
    return reported(request)
  },
}
