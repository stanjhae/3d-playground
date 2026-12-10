import { createClient } from '@supabase/supabase-js'

import { LANDING_SEO } from '../landing-copy.ts'
import { OG_IMAGE_PATH, OG_IMAGE_SIZE } from '../landing-seo.ts'
import { replaceSiteHead } from '../html-shell.ts'
import { lookCardHead } from '../og-card.ts'
import { type PublicLimiter, sharedLimiter } from '../rate-limit.ts'
import { SHARE_CARD } from '../share-card.ts'
import { type PublicProfile, readPublicProfile } from './publication.ts'
import { type FlpServerEnv, flpServerEnv } from './server.ts'
import { SHELL_PATH, shareStatus } from './share-page.ts'

/**
 * `/u/:handle` for every visitor (`api/og-profile.ts`): the app shell with
 * the designer's own link preview in its head (their name, how many designs
 * and votes, and their most-voted design's card), so a lookbook shared from
 * the profile's own buttons doesn't preview as the home page (benchmark
 * P1-3). An unknown or private profile is a real 404, as the share page is
 * (P2-3). Nothing is cached: making a profile private takes effect at once.
 */

const SITE_NAME = 'Fashion Leader Vote'

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** "Ada Lovelace (@ada)", or "@ada" without a public name. */
export function profileTitle({ profile }: { profile: Pick<PublicProfile, 'handle' | 'displayName'> }) {
  const name = profile.displayName?.trim()
  return name ? `${name.slice(0, 40)} (@${profile.handle})` : `@${profile.handle}`
}

export function profileDescription({ profile }: { profile: Pick<PublicProfile, 'designs'> }) {
  const votes = profile.designs.reduce((sum, design) => sum + design.votes, 0)
  return `${plural(profile.designs.length, 'design')}, ${plural(votes, 'vote')}. See their lookbook and vote on ${SITE_NAME}.`
}

/**
 * The most-voted design's card (`/s/:slug/card.jpg`, pinned to its live
 * version), or null without a design. No `c`: the profile doesn't know the
 * words its card was published with, so that URL is drawn fresh each time.
 */
export function profileCardPath({ profile }: { profile: Pick<PublicProfile, 'designs'> }) {
  const top = profile.designs.reduce<PublicProfile['designs'][number] | null>(
    (best, design) => (!best || design.votes > best.votes ? design : best),
    null,
  )

  if (!top) {
    return null
  }

  const seq = new URL(top.image, 'http://x').searchParams.get('seq')
  return `/s/${encodeURIComponent(top.slug)}/card.jpg${seq ? `?seq=${seq}` : ''}`
}

/** The head tags for one profile, escaped by `lookCardHead`. */
export function profileHead({ origin, profile }: { origin: string; profile: PublicProfile }) {
  const title = profileTitle({ profile })
  const card = profileCardPath({ profile })

  return lookCardHead({
    title,
    author: '',
    description: profileDescription({ profile }),
    descriptionMax: 200,
    imageUrl: `${origin}${card ?? OG_IMAGE_PATH}`,
    imageType: card ? 'image/jpeg' : 'image/png',
    imageWidth: card ? SHARE_CARD.width : OG_IMAGE_SIZE.width,
    imageHeight: card ? SHARE_CARD.height : OG_IMAGE_SIZE.height,
    imageAlt: card ? `${title}'s most-voted design, with the call to vote on ${SITE_NAME}` : LANDING_SEO.imageAlt,
    pageUrl: `${origin}/u/${encodeURIComponent(profile.handle)}`,
    canonical: true,
  })
}

/** The built app shell, from this deployment's own origin (`SHELL_PATH`). */
async function fetchShell(origin: string) {
  try {
    const response = await fetch(`${origin}${SHELL_PATH}`, { headers: { Accept: 'text/html' } })
    return response.ok ? await response.text() : null
  } catch {
    return null
  }
}

/** The profile, `'missing'` for an unknown or private one, or null when it couldn't be read. */
async function loadProfile({ env, handle }: { env: FlpServerEnv; handle: string }) {
  const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  // The API's own read, so the page and `/api/flp/public/u/:handle` can't disagree on who is public.
  const response = await readPublicProfile({
    admin,
    handle,
    respond: ({ status, body }) => Response.json(body ?? null, { status }),
  })

  if (response.status === 404) {
    return 'missing' as const
  }

  return response.ok ? ((await response.json()) as PublicProfile) : null
}

export async function handleProfilePage({
  request,
  env = flpServerEnv(),
  loadShell = fetchShell,
  limiter = sharedLimiter,
}: {
  request: Request
  env?: FlpServerEnv | null
  loadShell?: (origin: string) => Promise<string | null>
  limiter?: PublicLimiter
}) {
  const url = new URL(request.url)
  const handle = url.searchParams.get('handle') ?? url.pathname.match(/^\/u\/([^/]+)\/?$/)?.[1] ?? ''
  const shellLoad = loadShell(url.origin).catch(() => null)
  const decision = await limiter({ request, bucket: 'share_page' })
  let readFailed = false
  const found =
    env && decision.allowed
      ? await loadProfile({ env, handle }).catch((error: unknown) => {
          console.error('flp profile page read failed', { error })
          return null
        })
      : null

  if (env && decision.allowed && found === null) {
    readFailed = true
  }

  const profile = found && found !== 'missing' ? found : null
  const shell = await shellLoad
  // Unknown, private or unreadable: the shell's own site card, which the app replaces with its not-available page.
  const html = shell
    ? profile
      ? replaceSiteHead({ shell, head: profileHead({ origin: url.origin, profile }) })
      : shell
    : `<!doctype html><html lang="en"><head><meta charset="utf-8" />\n${profile ? profileHead({ origin: url.origin, profile }) : `<title>${SITE_NAME}</title>`}\n</head><body><p>Opening the profile.</p></body></html>`

  return new Response(html, {
    status: shareStatus({ decision, checked: Boolean(env) && !readFailed, found: Boolean(profile) }),
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(decision.allowed ? {} : { 'Retry-After': decision.reason === 'limited' ? String(decision.retryAfter) : '30' }),
    },
  })
}
