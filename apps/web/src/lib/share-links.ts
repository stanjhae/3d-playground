/**
 * Plain share links for a public page: each network's own "share this URL"
 * address, opened in a new tab. No scripts, buttons or pixels from the
 * networks are loaded, so nothing is sent to them until the visitor clicks
 * and nothing on our page changes the CSP.
 */

export type ShareTargetId = 'x' | 'whatsapp' | 'pinterest' | 'facebook'

export type ShareTarget = { id: ShareTargetId; label: string; href: string }

function withQuery(base: string, query: Record<string, string>) {
  return `${base}?${new URLSearchParams(query).toString()}`
}

/**
 * X, WhatsApp, Pinterest (with `image`, the 1200×630 share card, as the
 * pin's picture) and Facebook. Pinterest needs a picture, so it is left out
 * without one.
 */
export function shareTargets({ url, title, image }: { url: string; title: string; image?: string | null }): ShareTarget[] {
  const text = title.trim()
  const targets: ShareTarget[] = [
    { id: 'x', label: 'X', href: withQuery('https://x.com/intent/tweet', text ? { text, url } : { url }) },
    { id: 'whatsapp', label: 'WhatsApp', href: withQuery('https://wa.me/', { text: text ? `${text} ${url}` : url }) },
  ]

  if (image) {
    targets.push({
      id: 'pinterest',
      label: 'Pinterest',
      href: withQuery('https://www.pinterest.com/pin/create/button/', { url, media: image, description: text || url }),
    })
  }

  targets.push({ id: 'facebook', label: 'Facebook', href: withQuery('https://www.facebook.com/sharer/sharer.php', { u: url }) })
  return targets
}

/**
 * What a shared design's post says: the call to vote first, since X and
 * WhatsApp put it before the link (benchmark P2-6). A link-only design
 * takes no votes, so it is only named.
 */
export function designShareText({ title, linkOnly = false }: { title: string; linkOnly?: boolean }) {
  const quoted = `“${title.trim() || 'Untitled design'}”`
  return linkOnly ? `${quoted} on Fashion Leader Vote` : `Vote for ${quoted} on Fashion Leader Vote`
}

/**
 * A listed design's 1200×630 card, as its link preview shows it
 * (`/s/:slug/card.jpg`, drawn on the server from the front view).
 */
export function shareCardUrl({ origin, slug }: { origin: string; slug: string }) {
  return `${origin}/s/${encodeURIComponent(slug)}/card.jpg`
}

/** Whether this browser offers its own share sheet for a link. */
export function canShareNatively(nav: Partial<Navigator> | undefined = globalThis.navigator) {
  if (!nav || typeof nav.share !== 'function') {
    return false
  }

  try {
    return typeof nav.canShare === 'function' ? nav.canShare({ url: 'https://example.com/' }) : true
  } catch {
    return false
  }
}

export type NativeShareResult = 'shared' | 'cancelled' | 'failed'

/** Opens the system share sheet. Closing the sheet is a cancel, not a failure. */
export async function shareNatively({
  url,
  title,
  nav = globalThis.navigator,
}: {
  url: string
  title: string
  nav?: Partial<Navigator>
}): Promise<NativeShareResult> {
  if (!nav || typeof nav.share !== 'function') {
    return 'failed'
  }

  try {
    await nav.share({ title: title.trim() || undefined, url })
    return 'shared'
  } catch (error) {
    return error instanceof Error && error.name === 'AbortError' ? 'cancelled' : 'failed'
  }
}
