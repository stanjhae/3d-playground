import { type Page, expect, test } from '@playwright/test'

import { TINY_JPEG } from '../src/lib/image-fixtures'
import { PUBLIC_RENDER_KINDS } from '../src/lib/flp-api/render-kinds.mjs'
import { createTee } from './garment-step'
import { deleteAccounts, expectSaved, localSql, newEmail, signIn } from './helpers'

/**
 * Tester pass 3, votes and ranking: one honest count everywhere with held
 * votes beside it, ties marked on Ranking, your own designs under Yours on
 * Vote, no voting on your own design, and a My Studio picture that stays
 * put while a design is unpublished.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** Creates and publishes a tee from My Studio; returns its id and slug. */
async function publishTee({ page }: { page: Page }) {
  await page.goto('/studio')
  await createTee({ page })
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!

  // Through the API, not the page, which may still be moving between studio steps.
  let token = ''
  await expect(async () => {
    token = await page.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)
    expect(token).toBeTruthy()
  }).toPass()
  const headers = { Authorization: `Bearer ${token}` }
  const seq = ((await (await page.request.get(`/api/flp/designs/${designId}`, { headers })).json()) as { headSeq: number }).headSeq
  const renders = PUBLIC_RENDER_KINDS.map((kind: string) => ({ kind, data: Buffer.from(TINY_JPEG).toString('base64') }))
  expect((await page.request.post(`/api/flp/designs/${designId}/renders`, { headers, data: { seq, renders } })).status()).toBeLessThan(300)
  const published = await page.request.post(`/api/flp/designs/${designId}/publication`, { headers, data: { seq } })
  expect(published.status()).toBeLessThan(300)
  const slug = ((await published.json()) as { slug: string }).slug

  return { designId, slug }
}

test('a new account’s vote reads the same on the share page, My Studio and Ranking', async ({ page, browser }) => {
  test.setTimeout(150_000)
  const owner = newEmail({ label: 'p3-owner' })
  const voter = newEmail({ label: 'p3-voter' })
  emails.push(owner, voter)

  await signIn({ page, email: owner })
  const { slug } = await publishTee({ page })

  // The owner can't vote for their own design, and the page says why.
  await page.goto(`/s/${slug}`)
  const own = page.getByRole('button', { name: 'Your design', exact: true })
  await expect(own).toBeDisabled()
  await expect(page.getByText('You can’t vote for your own design.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Vote', exact: true })).toHaveCount(0)
  // The API refuses one too.
  const direct = await page.evaluate(async (s) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token as string
    return (await fetch(`/api/flp/public/${s}/vote`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })).status
  }, slug)
  expect(direct).toBe(409)

  // A minutes-old account votes: the count stays the counted number, the held vote is beside it.
  const voterContext = await browser.newContext()
  const visitor = await voterContext.newPage()
  await signIn({ page: visitor, email: voter, returnTo: `/s/${slug}` })
  // The rule is one tap away under How votes count, not a sentence under the button (beginner audit, 10 Dec).
  await expect(visitor.getByText(/Votes from a new account count once the account is a day old/)).toBeHidden()
  await visitor.getByTestId('how-votes-count').getByText('How votes count').click()
  await expect(visitor.getByText(/Votes from a new account count once the account is a day old/)).toBeVisible()
  const count = visitor.getByTestId('vote-count')
  await expect(count).toHaveText('0 votes')
  // A first vote asks for the terms, then lands.
  await visitor.getByRole('button', { name: 'Vote', exact: true }).click()
  const landed = visitor.waitForResponse(
    (response) => response.url().endsWith(`/public/${slug}/vote`) && response.request().method() === 'POST' && response.status() === 200,
  )
  await visitor.getByRole('button', { name: 'Accept and vote' }).click()
  await landed
  await expect(visitor.getByRole('button', { name: 'Voted', exact: true })).toBeVisible()
  // Never "1 vote" here while Ranking says 0 (the tester's report). The voter's
  // own held vote is said once, in one short line, not again as "+1 pending".
  await expect(count).toHaveText('0 votes')
  await expect(visitor.getByText('Thanks!', { exact: true })).toBeVisible()
  await expect(visitor.getByText(/^Counts on the ranking (from tomorrow|later today)\.$/)).toBeVisible()
  await expect(visitor.getByTestId('vote-pending')).toHaveCount(0)

  // Ranking: with no counted vote or matchup yet it isn't ranked; it is listed
  // at the foot, waiting for its first vote (client clip 15, 11 Dec).
  await visitor.goto('/ranking')
  await expect(visitor.getByTestId('feed-loading')).toHaveCount(0)
  const waiting = visitor.getByTestId('unranked')
  await expect(waiting.getByRole('heading', { name: 'Waiting for its first vote or matchup' })).toBeVisible()
  await expect(waiting.locator(`a[href="/s/${slug}"]`)).toHaveCount(1)
  await expect(visitor.getByTestId('unranked-note')).toContainText('joins the ranking with its first counted vote or matchup')

  // Anyone else sees the held vote beside the count on the share page.
  const stranger = await browser.newContext()
  const strangerPage = await stranger.newPage()
  await strangerPage.goto(`/s/${slug}`)
  await expect(strangerPage.getByTestId('vote-count')).toHaveText('0 votes')
  await expect(strangerPage.getByTestId('vote-pending')).toHaveText('+1 pending (counts within 24 h)')
  await stranger.close()

  // My Studio: the same numbers, with the rule.
  await page.goto('/studio')
  const card = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'View page' }) })
  await expect(card.getByTestId('vote-count')).toHaveText('0 votes')
  await expect(card.getByTestId('vote-pending')).toHaveText('+1 pending (counts within 24 h)')

  await voterContext.close()
})

test('ties on Ranking are marked, the rule is on the page, and designs with nothing counted wait off it', async ({ page, browser }) => {
  test.setTimeout(150_000)
  const owner = newEmail({ label: 'p3-ties' })
  const voter = newEmail({ label: 'p3-ties-voter' })
  emails.push(owner, voter)

  await signIn({ page, email: owner })
  const first = await publishTee({ page })
  const second = await publishTee({ page })
  const quiet = await publishTee({ page })

  // A day-old account votes for the first two, so both count one vote and no matchups.
  const voterContext = await browser.newContext()
  const voterPage = await voterContext.newPage()
  await signIn({ page: voterPage, email: voter })
  localSql({ sql: `update auth.users set created_at = now() - interval '2 days' where email = '${voter}'` })
  const token = await voterPage.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)

  for (const { slug } of [first, second]) {
    const voted = await voterPage.request.post(`/api/flp/public/${slug}/vote`, { headers: { Authorization: `Bearer ${token}` } })
    expect(voted.status()).toBe(200)
  }

  await voterContext.close()

  await page.goto('/ranking')
  await expect(page.getByTestId('tie-rule')).toContainText('share a rank, shown as =3')

  // The same count and no picks: the same rank, each marked tied, saying what it rests on.
  const cards = [first, second].map(({ slug }) => page.getByRole('listitem').filter({ has: page.locator(`a[href="/s/${slug}"]`) }))
  const ranks = []

  for (const card of cards) {
    await expect(card.getByText(/^=\d+ tied$/)).toBeVisible()
    await expect(card.getByTestId('vote-count')).toHaveText('1 vote')
    ranks.push(await card.getByLabel(/^Tied for rank \d+$/).getAttribute('aria-label'))
  }

  expect(ranks[0]).toBe(ranks[1])

  // No vote and no matchup: not listed as tied last, but listed under the ranking, waiting.
  await expect(page.getByTestId('unranked').locator(`a[href="/s/${quiet.slug}"]`)).toHaveCount(1)
  await expect(page.getByTestId('unranked-note')).toBeVisible()
})

test('Vote shows your own design under Yours, not votable, and My Studio keeps the picture while unpublishing', async ({ page }) => {
  test.setTimeout(150_000)
  const owner = newEmail({ label: 'p3-own' })
  emails.push(owner)

  await signIn({ page, email: owner })
  const { slug } = await publishTee({ page })

  await page.goto('/vote')
  await expect(page.getByTestId('feed-loading')).toHaveCount(0)
  // Not in the list to vote on, but in its own row, marked and saying where it is (client clip 15, 11 Dec).
  const yours = page.getByTestId('yours-row')
  await expect(yours.getByRole('heading', { name: 'Yours' })).toBeVisible()
  const own = yours.getByRole('listitem').filter({ has: page.locator(`a[href="/s/${slug}"]`) })
  await expect(own.getByText('Yours', { exact: true })).toBeVisible()
  await expect(own.locator('[data-own-note]')).toContainText('In Vote. It joins Ranking with its first counted vote or matchup.')
  await expect(own.getByRole('button', { name: /^Vote/ })).toHaveCount(0)
  await expect(page.locator(`a[href="/s/${slug}"]`)).toHaveCount(1)
  await page.goto('/studio')

  // The published card shows its stored picture; unpublishing never drops it to the placeholder.
  const card = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'View page' }) })
  const picture = card.locator('[data-thumbnail]')
  await expect(picture).toHaveAttribute('data-thumbnail', 'render')
  await picture.evaluate((element) => {
    const seen: string[] = []
    ;(window as unknown as { thumbnailsSeen: string[] }).thumbnailsSeen = seen
    new MutationObserver(() => seen.push(element.getAttribute('data-thumbnail') ?? '')).observe(element, {
      attributes: true,
      attributeFilter: ['data-thumbnail'],
    })
  })

  await card.getByRole('button', { name: /^More actions for / }).click()
  await card.getByRole('button', { name: /^Unpublish / }).click()
  await page.getByRole('button', { name: 'Yes, unpublish' }).click()
  await expect(page.getByRole('status').filter({ hasText: /^Unpublished / })).toBeAttached()
  const privateCard = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'Publish…' }) })
  // Its 3D still from the studio, or the flat one (collaborator point 13).
  await expect(privateCard.locator('[data-thumbnail]')).toHaveAttribute('data-thumbnail', /^(draft|still)$/)
  expect(await page.evaluate(() => (window as unknown as { thumbnailsSeen: string[] }).thumbnailsSeen)).not.toContain('placeholder')
})
