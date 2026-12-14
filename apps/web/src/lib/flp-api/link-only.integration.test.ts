import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

/** Every edge purge the API asks Vercel for (`edge-cache.ts`). */
const purged = vi.hoisted(() => [] as string[])

vi.mock('@vercel/functions', () => ({
  dangerouslyDeleteByTag: async (tags: string[]) => {
    purged.push(...tags)
  },
}))

import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { TINY_JPEG } from '../image-fixtures'
import { type Account, acceptTermsFor, createAccount, withImageAsset } from './integration-harness'
import { PUBLIC_IMAGE_EDGE_SECONDS, publicImageCacheTag } from './edge-cache'
import { takeDownPublication } from './moderation'
import { PUBLIC_RENDER_KINDS } from './publication'
import { type FlpServerEnv, flpServerEnv, handleFlpRequest } from './server'
import { handleSharePage } from './share-page'

/**
 * Link-only publications (FLV2-05, `20261209090000_flp_unlisted_links.sql`)
 * against a real local Supabase: live at the share link, listed nowhere,
 * and open to nothing that belongs to listed designs (votes, comments,
 * remixes, matchups). Opt-in like the other suites: `pnpm test:integration`.
 */

const processEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const baseEnv = processEnv.FLP_INTEGRATION === '1' ? flpServerEnv(processEnv) : null
const env = baseEnv ? { ...baseEnv, community: true, rateLimits: { publish: 1000, save: 1000 } } : null

const DOCUMENT = withImageAsset({ document: GOLDEN_DOCUMENT, assetId: 'asset_lib_cross-simple' })
const RENDERS = PUBLIC_RENDER_KINDS.map((kind) => ({ kind, data: btoa(String.fromCharCode(...TINY_JPEG)) }))

type Method = 'GET' | 'POST' | 'DELETE'

describe.skipIf(!env)('link-only publications against local Supabase', () => {
  const serverEnv = env as FlpServerEnv
  const handle = `lo-${crypto.randomUUID().slice(0, 8)}`
  let admin: SupabaseClient
  let owner: Account
  let visitor: Account

  function api({ path, method = 'GET', token, body }: { path: string; method?: Method; token?: string; body?: unknown }) {
    return handleFlpRequest({
      env: serverEnv,
      request: new Request(`http://localhost/api/flp/${path}`, {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    })
  }

  async function ok<T>(args: { path: string; method?: Method; token?: string; body?: unknown }): Promise<T> {
    const response = await api(args)
    expect(response.status, `${args.method ?? 'GET'} ${args.path}`).toBeLessThan(300)
    return (await response.json()) as T
  }

  async function design({ title }: { title: string }) {
    const created = await ok<{ designId: string }>({
      path: 'designs',
      method: 'POST',
      token: owner.token,
      body: { mutationKey: crypto.randomUUID(), title, content: DOCUMENT },
    })
    await ok({ path: `designs/${created.designId}/renders`, method: 'POST', token: owner.token, body: { seq: 1, renders: RENDERS } })
    return created.designId
  }

  function publish({ designId, audience, allowRemix }: { designId: string; audience?: 'public' | 'link'; allowRemix?: boolean }) {
    return ok<{ slug: string; status: string; seq: number | null }>({
      path: `designs/${designId}/publication`,
      method: 'POST',
      token: owner.token,
      body: { seq: 1, ...(audience ? { audience } : {}), ...(allowRemix === undefined ? {} : { allowRemix }) },
    })
  }

  async function row({ designId }: { designId: string }) {
    const { data } = await admin.from('publications').select('status, allow_remix, version_seq').eq('design_id', designId).single()
    const { data: owned } = await admin.from('designs').select('visibility').eq('id', designId).single()
    return { ...(data as { status: string; allow_remix: boolean; version_seq: number | null }), visibility: owned?.visibility as string }
  }

  /** Every place a listed design shows up, as slugs. */
  async function listedSlugs() {
    const board = await ok<{ designs: Array<{ slug: string }> }>({ path: 'public?window=all' })
    const feed = await ok<{ designs: Array<{ slug: string }> }>({ path: 'public/feed' })
    const profile = await ok<{ designs: Array<{ slug: string }> }>({ path: `public/u/${handle}` })
    return {
      board: board.designs.map((entry) => entry.slug),
      feed: feed.designs.map((entry) => entry.slug),
      profile: profile.designs.map((entry) => entry.slug),
    }
  }

  beforeAll(async () => {
    admin = createClient(serverEnv.url, serverEnv.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    owner = await createAccount({ admin, env: serverEnv, label: 'link-only-owner' })
    visitor = await createAccount({ admin, env: serverEnv, label: 'link-only-visitor' })
    await acceptTermsFor({ admin, account: owner })
    await acceptTermsFor({ admin, account: visitor })
    await ok({ path: 'profile', method: 'POST', token: owner.token, body: { handle, profilePublic: true } })
  })

  afterAll(async () => {
    for (const account of [owner, visitor]) {
      if (account) await admin.auth.admin.deleteUser(account.id)
    }
  })

  test('a link-only design is live at its link and says so, with no remixing', async () => {
    const designId = await design({ title: 'Just for friends' })
    const published = await publish({ designId, audience: 'link', allowRemix: true })

    expect(published).toMatchObject({ status: 'unlisted', seq: 1 })
    expect(await row({ designId })).toMatchObject({ status: 'unlisted', allow_remix: false, visibility: 'unlisted' })

    const page = await ok<{ slug: string; linkOnly?: boolean }>({ path: `public/${published.slug}` })
    expect(page).toMatchObject({ slug: published.slug, linkOnly: true })
    expect((await api({ path: `public/${published.slug}/image` })).status).toBe(200)

    const card = await (
      await handleSharePage({
        env: serverEnv,
        request: new Request(`http://localhost/api/og-share?slug=${published.slug}`, { headers: { 'User-Agent': 'Slackbot' } }),
      })
    ).text()
    expect(card).toContain('og:title" content="Just for friends"')
    // No call to vote: not in the words, and the front view instead of the vote card.
    expect(card).toContain('“Just for friends”')
    expect(card).toContain(', designed in 3D on Fashion Leader Vote.')
    expect(card).not.toContain('Vote for')
    expect(card).not.toContain(`/s/${published.slug}/card.jpg`)

    const owned = await ok<{ publication: { status: string } }>({ path: `designs/${designId}/publication`, token: owner.token })
    expect(owned.publication.status).toBe('unlisted')
  })

  test('it is in no listing, and takes no votes, comments, remixes or matchups', async () => {
    const listedId = await design({ title: 'On the board' })
    const listed = await publish({ designId: listedId, audience: 'public' })
    const hiddenId = await design({ title: 'Off the board' })
    const hidden = await publish({ designId: hiddenId, audience: 'link' })

    const slugs = await listedSlugs()
    expect(slugs.board).toContain(listed.slug)
    expect(slugs.feed).toContain(listed.slug)
    expect(slugs.profile).toContain(listed.slug)
    expect(slugs.board).not.toContain(hidden.slug)
    expect(slugs.feed).not.toContain(hidden.slug)
    expect(slugs.profile).not.toContain(hidden.slug)

    expect((await api({ path: `public/${hidden.slug}/vote`, method: 'POST', token: visitor.token })).status).toBeGreaterThanOrEqual(400)
    expect((await api({ path: `public/${hidden.slug}/comments`, method: 'POST', token: visitor.token, body: { body: 'Nice' } })).status).toBeGreaterThanOrEqual(400)
    expect(
      (await api({ path: `public/${hidden.slug}/remix`, method: 'POST', token: visitor.token, body: { mutationKey: crypto.randomUUID(), seq: 1 } })).status,
    ).toBeGreaterThanOrEqual(400)
    expect(
      (await api({ path: 'public/matchups', method: 'POST', token: visitor.token, body: { left: listed.slug, right: hidden.slug } })).status,
    ).toBeGreaterThanOrEqual(400)

    // Nothing was recorded against it.
    const { count: votes } = await admin.from('publication_votes').select('*', { count: 'exact', head: true }).eq('slug', hidden.slug)
    expect(votes).toBe(0)
  })

  test('switching to public lists it at the same link; a republish with no audience keeps it', async () => {
    const designId = await design({ title: 'Going public' })
    const first = await publish({ designId, audience: 'link' })

    // No audience sent: stays link-only.
    expect(await publish({ designId })).toMatchObject({ slug: first.slug, status: 'unlisted' })

    const switched = await publish({ designId, audience: 'public' })
    expect(switched).toMatchObject({ slug: first.slug, status: 'published' })
    expect(await row({ designId })).toMatchObject({ visibility: 'published' })
    expect((await listedSlugs()).board).toContain(first.slug)

    // And back again: it leaves the listings, the link still works.
    expect(await publish({ designId, audience: 'link' })).toMatchObject({ slug: first.slug, status: 'unlisted' })
    expect((await listedSlugs()).board).not.toContain(first.slug)
    expect((await api({ path: `public/${first.slug}` })).status).toBe(200)

    // A first publish with no audience is public, as before (older clients).
    const otherId = await design({ title: 'Old client' })
    expect(await publish({ designId: otherId })).toMatchObject({ status: 'published' })
  })

  test('only a listed design’s pictures may sit on the edge, and every change of audience or unpublish purges them', async () => {
    const designId = await design({ title: 'Edge cached' })
    const listed = await publish({ designId, audience: 'public' })
    const tag = publicImageCacheTag({ slug: listed.slug })
    const image = () => api({ path: `public/${listed.slug}/image?seq=1` })

    expect(purged).toContain(tag)
    let response = await image()
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate')
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBe(`max-age=${PUBLIC_IMAGE_EDGE_SECONDS}`)
    expect(response.headers.get('Vercel-Cache-Tag')).toBe(tag)

    // Link-only: never cached, and what the edge held for the listed design goes.
    purged.length = 0
    await publish({ designId, audience: 'link' })
    expect(purged).toEqual([tag])
    response = await image()
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBeNull()

    // Public again, then unpublished: purged, and the picture is a 404 nobody keeps.
    await publish({ designId, audience: 'public' })
    purged.length = 0
    expect((await api({ path: `designs/${designId}/publication`, method: 'DELETE', token: owner.token })).status).toBe(204)
    expect(purged).toEqual([tag])
    response = await image()
    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBeNull()

    // Deleting a design purges the link it had, read before the rows go.
    const doomedId = await design({ title: 'Deleted soon' })
    const doomed = await publish({ designId: doomedId, audience: 'public' })
    purged.length = 0
    expect((await api({ path: `designs/${doomedId}`, method: 'DELETE', token: owner.token })).status).toBeLessThan(300)
    expect(purged).toEqual([publicImageCacheTag({ slug: doomed.slug })])
  })

  test('unpublishing a link-only design stops its link', async () => {
    const designId = await design({ title: 'Taking it back' })
    const { slug } = await publish({ designId, audience: 'link' })

    expect((await api({ path: `designs/${designId}/publication`, method: 'DELETE', token: owner.token })).status).toBe(204)
    expect(await row({ designId })).toMatchObject({ status: 'revoked', version_seq: null, visibility: 'private' })
    expect((await api({ path: `public/${slug}` })).status).toBe(404)
  })

  test('a takedown stops a link-only design, and a held design cannot go link-only', async () => {
    const designId = await design({ title: 'Reported link' })
    const { slug } = await publish({ designId, audience: 'link' })

    await takeDownPublication({ admin, slug, reason: 'Reported: copied artwork', heldBy: 'link-only-test' })
    expect(await row({ designId })).toMatchObject({ status: 'revoked', visibility: 'private' })
    expect((await api({ path: `public/${slug}` })).status).toBe(404)

    const retried = await api({
      path: `designs/${designId}/publication`,
      method: 'POST',
      token: owner.token,
      body: { seq: 1, audience: 'link' },
    })
    expect(retried.status).toBeGreaterThanOrEqual(400)
    expect(await row({ designId })).toMatchObject({ status: 'revoked' })
  })

  test('an unknown audience is refused', async () => {
    const designId = await design({ title: 'Odd audience' })
    const response = await api({
      path: `designs/${designId}/publication`,
      method: 'POST',
      token: owner.token,
      body: { seq: 1, audience: 'friends' },
    })
    expect(response.status).toBe(422)
  })
})
