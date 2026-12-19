import { type APIRequestContext, type Page, expect, test } from '@playwright/test'

import { TINY_JPEG } from '../src/lib/image-fixtures'
import { PUBLIC_RENDER_KINDS } from '../src/lib/flp-api/render-kinds.mjs'
import { createTee } from './garment-step'
import { deleteAccounts, expectNoCspViolations, expectSaved, localSql, newEmail, signIn, watchCsp } from './helpers'

/**
 * Account votes on a shared design (V1): signed out the page offers
 * sign-in and comes back; one vote per account, kept across a reload and a
 * republish; and the guest board's vote endpoint is gone.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('sign in to vote, vote once, take it back, and keep votes across a republish', async ({ page, browser, request }) => {
  test.setTimeout(150_000)
  const violations = await watchCsp({ context: page.context() })
  const owner = newEmail({ label: 'vote-owner' })
  const voter = newEmail({ label: 'voter' })
  emails.push(owner, voter)

  // The owner publishes directly: what's checked here is voting.
  await signIn({ page, email: owner })
  await createTee({ page })
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  const { token, seq } = await page.evaluate(async (id) => {
    const accessToken = JSON.parse(localStorage.getItem('flp-auth')!).access_token as string
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${accessToken}` } })
    return { token: accessToken, seq: (await response.json()).headSeq as number }
  }, designId)
  const headers = { Authorization: `Bearer ${token}` }
  const data = Buffer.from(TINY_JPEG).toString('base64')
  const renders = PUBLIC_RENDER_KINDS.map((kind: string) => ({ kind, data }))
  expect((await request.post(`/api/flp/designs/${designId}/renders`, { headers, data: { seq, renders } })).status()).toBeLessThan(300)

  async function publish({ api }: { api: APIRequestContext }) {
    const published = await api.post(`/api/flp/designs/${designId}/publication`, { headers, data: { seq } })
    expect(published.status()).toBeLessThan(300)
    return ((await published.json()) as { slug: string }).slug
  }

  const slug = await publish({ api: request })

  // Signed out: the count and a way to sign in that comes back here.
  const visitorContext = await browser.newContext()
  await watchCsp({ context: visitorContext, violations })
  const visitor = await visitorContext.newPage()
  await visitor.goto(`/s/${slug}`)
  const count = visitor.getByTestId('vote-count')
  await expect(count).toHaveText('0 votes')
  const signInToVote = visitor.getByRole('link', { name: 'Sign in to vote' })
  await expect(visitor.getByRole('button', { name: 'Vote' })).toHaveCount(0)
  // A direct cast without a session counts nothing.
  expect((await visitor.request.post(`/api/flp/public/${slug}/vote`)).status()).toBe(401)
  await signInToVote.click()
  await expect(visitor).toHaveURL(/\/sign-in\?/)
  expect(new URL(visitor.url()).searchParams.get('returnTo')).toBe(`/s/${slug}`)

  await signIn({ page: visitor, email: voter, returnTo: `/s/${slug}` })
  const vote = visitor.getByRole('button', { name: 'Vote', exact: true })
  await expect(vote).toHaveAttribute('aria-pressed', 'false')
  // A first vote asks for the terms once, then counts.
  await vote.click()
  await expect(visitor.getByRole('link', { name: 'terms of use' })).toBeVisible()
  await expect(count).toHaveText('0 votes')
  const firstVote = visitor.waitForResponse(
    (response) => response.url().endsWith(`/public/${slug}/vote`) && response.request().method() === 'POST' && response.status() === 200,
  )
  await visitor.getByRole('button', { name: 'Accept and vote' }).click()
  await firstVote
  const voted = visitor.getByRole('button', { name: 'Voted', exact: true })
  await expect(voted).toHaveAttribute('aria-pressed', 'true')
  // A minutes-old account's vote is kept but not counted yet, and it says when it will be.
  await expect(count).toHaveText('0 votes')
  await expect(visitor.getByText('Thanks!', { exact: true })).toBeVisible()
  await expect(visitor.getByText(/^Counts on the ranking (from tomorrow|later today)\.$/)).toBeVisible()

  // A day later (made so here), it counts, with nothing more to do.
  localSql({ sql: `update auth.users set created_at = now() - interval '25 hours' where email = '${voter}'` })

  // Kept across a reload, and seen by someone signed out.
  await visitor.reload()
  await expect(visitor.getByText(/Counts on the ranking/)).toHaveCount(0)
  await expect(voted).toBeVisible()
  await expect(count).toHaveText('1 vote')
  const stranger = await browser.newContext()
  const strangerPage = await stranger.newPage()
  await strangerPage.goto(`/s/${slug}`)
  await expect(strangerPage.getByTestId('vote-count')).toHaveText('1 vote')

  // Voting is a toggle: take it back, then vote again.
  await voted.click()
  await expect(vote).toHaveAttribute('aria-pressed', 'false')
  await expect(count).toHaveText('0 votes')
  // The count moves before the server answers; wait for the vote to land.
  const landed = visitor.waitForResponse(
    (response) => response.url().endsWith(`/public/${slug}/vote`) && response.request().method() === 'POST',
  )
  await vote.click()
  expect((await landed).status()).toBe(200)
  await expect(count).toHaveText('1 vote')

  // Unpublished, the page is gone; published again, the vote is still there.
  expect((await request.delete(`/api/flp/designs/${designId}/publication`, { headers })).status()).toBe(204)
  await visitor.reload()
  await expect(visitor.getByRole('heading', { name: 'This design is not available' })).toBeVisible()
  expect(await publish({ api: request })).toBe(slug)
  await visitor.reload()
  await expect(voted).toBeVisible()
  await expect(count).toHaveText('1 vote')

  // The owner sees the count, not the voter's vote, and can't vote for their own design.
  await page.goto(`/s/${slug}`)
  const ownVote = page.getByRole('button', { name: 'Your design', exact: true })
  await expect(page.getByTestId('vote-count')).toHaveText('1 vote')
  await expect(ownVote).toBeDisabled()
  await expect(page.getByText('You can’t vote for your own design.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Vote', exact: true })).toHaveCount(0)

  // The board ranks it this week, this month and of all time, and within its garment.
  await visitor.goto('/ranking')
  const card = visitor.getByRole('listitem').filter({ has: visitor.locator(`a[href="/s/${slug}"]`) })

  for (const period of ['This week', 'This month', 'All time']) {
    await visitor.getByRole('button', { name: period, exact: true }).click()
    await expect(visitor.getByRole('button', { name: period, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(card.getByTestId('vote-count')).toContainText('1 vote')
  }

  await visitor.getByRole('group', { name: 'Filter by garment' }).getByRole('button', { name: 'Tee', exact: true }).click()
  await expect(card).toBeVisible()

  // The owner turns on a profile; the board links to it, and it lists the design.
  const handle = `e2e-${Date.now().toString(36)}`
  await page.goto('/studio')
  await page.getByRole('textbox', { name: 'Profile handle' }).fill(handle)
  await page.getByRole('checkbox', { name: 'Show my profile' }).check()
  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText('Saved: your profile is public')).toBeVisible()
  await visitor.goto('/ranking')
  // "Tee · by Name": the name is the link to the profile.
  await card.getByTestId('design-byline').getByRole('link').click()
  await expect(visitor).toHaveURL(new RegExp(`/u/${handle}$`))
  await expect(visitor.getByRole('heading', { level: 1 })).toContainText(handle)
  await expect(visitor.locator(`a[href="/s/${slug}"]`)).toBeVisible()
  // The profile is a lookbook of the designer's published designs, and can be shared.
  await expect(visitor.getByRole('heading', { level: 2, name: 'Lookbook' })).toBeVisible()
  await expect(visitor.getByTestId('lookbook').getByRole('listitem')).toHaveCount(1)
  await visitor.locator(`a[href="/s/${slug}"]`).hover()
  await expect(visitor.getByTestId('lookbook').locator('img[src*="view=view_back"]')).toHaveCount(1)
  await expect(visitor.getByRole('link', { name: 'Share on X (opens in a new tab)' })).toHaveAttribute(
    'href',
    new RegExp(`^https://x\\.com/intent/tweet\\?.*url=${encodeURIComponent(`${new URL(visitor.url()).origin}/u/${handle}`).replace(/[.]/g, '\\.')}`),
  )

  // The voter reports the design; reporting again changes nothing.
  await visitor.goto(`/s/${slug}`)
  await visitor.getByRole('button', { name: 'Report this design' }).click()
  await visitor.getByRole('radio', { name: 'It’s spam or advertising' }).check()
  await visitor.getByRole('textbox', { name: /Anything we should know/ }).fill('Posted twice')
  await visitor.getByRole('button', { name: 'Send report' }).click()
  await expect(visitor.getByText('Thanks. We’ll look at this design.')).toBeVisible()

  await stranger.close()
  await visitorContext.close()
  expectNoCspViolations({ violations })
})

test('a new design shows on Vote, is voted on from its card, and then counts on Ranking', async ({ page, browser, request }) => {
  test.setTimeout(150_000)
  const owner = newEmail({ label: 'feed-owner' })
  const voter = newEmail({ label: 'feed-voter' })
  emails.push(owner, voter)

  await signIn({ page, email: owner })
  await createTee({ page })
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  const { token, seq } = await page.evaluate(async (id) => {
    const accessToken = JSON.parse(localStorage.getItem('flp-auth')!).access_token as string
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${accessToken}` } })
    return { token: accessToken, seq: (await response.json()).headSeq as number }
  }, designId)
  const headers = { Authorization: `Bearer ${token}` }
  const data = Buffer.from(TINY_JPEG).toString('base64')
  const renders = PUBLIC_RENDER_KINDS.map((kind: string) => ({ kind, data }))
  expect((await request.post(`/api/flp/designs/${designId}/renders`, { headers, data: { seq, renders } })).status()).toBeLessThan(300)
  const published = await request.post(`/api/flp/designs/${designId}/publication`, { headers, data: { seq } })
  const slug = ((await published.json()) as { slug: string }).slug

  /** The design's card on Vote, loading more pages until it shows. */
  async function feedCard({ on }: { on: Page }) {
    const card = on.getByRole('listitem').filter({ has: on.locator(`a[href="/s/${slug}"]`) })
    await expect(on.getByRole('heading', { name: 'Vote', exact: true })).toBeVisible()
    await expect(on.getByTestId('feed-loading')).toHaveCount(0)

    for (let page = 0; page < 20 && (await card.count()) === 0; page += 1) {
      const more = on.getByRole('button', { name: 'Load more' })
      if ((await more.count()) === 0) break
      await more.click()
      await expect(more.or(on.locator(`a[href="/s/${slug}"]`)).first()).toBeVisible()
    }

    return card
  }

  // The owner doesn't see their own design to vote on: only under Yours, with no Vote button.
  await page.goto('/vote')
  await expect(page.getByRole('heading', { name: 'Vote', exact: true })).toBeVisible()
  await expect(page.getByTestId('feed-loading')).toHaveCount(0)
  await expect(page.locator(`a[href="/s/${slug}"]`)).toHaveCount(1)
  await expect(page.getByTestId('yours-row').locator(`a[href="/s/${slug}"]`)).toHaveCount(1)
  await expect(page.getByTestId('yours-row').getByRole('button', { name: 'Vote', exact: true })).toHaveCount(0)
  // Your row is on top, so its first picture is the one fetched first (LCP work, 13 Dec).
  await expect(page.locator('img[fetchpriority="high"]')).toHaveCount(1)
  await expect(page.getByTestId('yours-row').locator('img').first()).toHaveAttribute('fetchpriority', 'high')

  // Signed out: it's there, needing votes, with no Vote button and a way to sign in.
  const visitorContext = await browser.newContext()
  const visitor = await visitorContext.newPage()
  const feedReads: string[] = []
  visitor.on('request', (request) => {
    const url = new URL(request.url())
    // The first page only: "Load more" reads later ones with a cursor.
    if (url.pathname === '/api/flp/public/feed' && !url.search) feedReads.push(request.url())
  })
  await visitor.goto('/vote')
  let card = await feedCard({ on: visitor })
  await expect(card.getByText('Needs votes')).toBeVisible()
  await expect(card.getByTestId('vote-count')).toHaveText('0 votes')
  await expect(visitor.getByRole('button', { name: 'Vote', exact: true })).toHaveCount(0)
  // Vote's largest paint on a phone is its top picture: fetched first and
  // never lazy, the first row eager, the rest lazy. In the production build
  // the page's code is preloaded beside the entry (vote.html), so the route
  // doesn't wait for the entry to ask for it (LCP work, 13 Dec).
  const pictures = visitor.getByRole('img', { name: /, front view$/ })
  await expect(pictures.first()).toHaveAttribute('fetchpriority', 'high')
  await expect(pictures.first()).toHaveAttribute('loading', 'eager')
  await expect(visitor.locator('img[fetchpriority="high"]')).toHaveCount(1)
  for (const index of [3, 4, 5]) {
    if ((await pictures.count()) > index) {
      await expect(pictures.nth(index)).toHaveAttribute('loading', 'lazy')
    }
  }
  if (process.env.E2E_SERVER === 'preview' || process.env.E2E_BASE_URL) {
    await expect(visitor.locator('link[rel="modulepreload"][href^="/assets/vote-"]')).toHaveCount(1)
    // vote.html's boot script asks for the feed beside the entry and
    // preloads the top picture once it answers; the app takes that answer
    // rather than asking again (LCP work, 15 Dec).
    await expect(visitor.locator('script[src^="/assets/vote-boot-"]')).toHaveCount(1)
    const top = await pictures.first().getAttribute('src')
    await expect(visitor.locator('link[rel="preload"][as="image"][fetchpriority="high"]')).toHaveAttribute('href', top!)
    expect(feedReads, 'the first page of the feed is read once').toHaveLength(1)
  }
  await visitor.getByRole('link', { name: 'Sign in to vote' }).click()
  await expect(visitor).toHaveURL(/\/sign-in\?/)
  expect(new URL(visitor.url()).searchParams.get('returnTo')).toBe('/vote')

  // A day-old voter votes from the card, accepting the terms there.
  await signIn({ page: visitor, email: voter, returnTo: '/vote' })
  localSql({ sql: `update auth.users set created_at = now() - interval '25 hours' where email = '${voter}'` })
  await visitor.reload()
  card = await feedCard({ on: visitor })
  const vote = card.getByRole('button', { name: 'Vote', exact: true })
  await expect(vote).toHaveAttribute('aria-pressed', 'false')
  await vote.click()
  // The reload below must not cut the vote off mid-request (a loaded machine, 15 Dec).
  const recorded = visitor.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(`/api/flp/public/${slug}/vote`) && response.ok())
  await card.getByRole('button', { name: 'Accept and vote' }).click()
  await recorded
  await expect(card.getByRole('button', { name: 'Voted', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(card.getByTestId('vote-count')).toHaveText('1 vote')

  // Read back with the feed, the card knows the vote without asking again.
  await visitor.reload()
  card = await feedCard({ on: visitor })
  await expect(card.getByRole('button', { name: 'Voted', exact: true })).toBeVisible()

  // Ranking shows the count.
  await visitor.getByRole('link', { name: 'Ranking', exact: true }).first().click()
  await expect(visitor.getByRole('heading', { name: 'Ranking', exact: true })).toBeVisible()
  const ranked = visitor.getByRole('listitem').filter({ has: visitor.locator(`a[href="/s/${slug}"]`) })
  await expect(ranked.getByTestId('vote-count')).toHaveText('1 vote')
  await expect(ranked.getByLabel(/^(?:Tied for rank|Rank) \d+$/)).toBeVisible()

  await visitorContext.close()
})

test('the guest board vote endpoint is retired', async ({ request }) => {
  const byQuery = await request.post('/api/designs?voteId=look-atelier-ivory')
  expect(byQuery.status()).toBe(410)
  expect((await request.post('/api/designs/look-atelier-ivory/vote')).status()).toBe(404)
})
