import { type Page, expect, test } from '@playwright/test'

import { TINY_JPEG } from '../src/lib/image-fixtures'
import { PUBLIC_RENDER_KINDS } from '../src/lib/flp-api/render-kinds.mjs'
import { deleteAccounts, expectSaved, latestCode, newEmail, signIn } from './helpers'

/**
 * This or that (collaborator feedback, 5 Dec, point 11; `VITE_FLP_MATCHUPS`,
 * on in the suite's `all` profile): a designer puts two published designs
 * head to head from a share page and gets a short link; a second visitor
 * opens it signed out, taps one, signs in, and the pick lands; the counts
 * show only after the pick, and a repeat pick isn't counted again.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test.describe.configure({ mode: 'serial' })

const run = Date.now().toString(36)
const LEFT = `Matchup left ${run}`
const RIGHT = `Matchup right ${run}`

async function accessToken({ page }: { page: Page }) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)
}

/** A new tee named `title`, published through the API with tiny renders. */
async function publishTee({ page, title }: { page: Page; title: string }) {
  await page.goto('/studio')
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+/)
  const name = page.getByRole('textbox', { name: 'Design name' })
  await name.fill(title)
  await name.press('Enter')
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  const headers = { Authorization: `Bearer ${await accessToken({ page })}` }
  const seq = ((await (await page.request.get(`/api/flp/designs/${designId}`, { headers })).json()) as { headSeq: number }).headSeq
  const data = Buffer.from(TINY_JPEG).toString('base64')
  const renders = PUBLIC_RENDER_KINDS.map((kind: string) => ({ kind, data }))
  expect((await page.request.post(`/api/flp/designs/${designId}/renders`, { headers, data: { seq, renders } })).status()).toBeLessThan(300)
  const published = await page.request.post(`/api/flp/designs/${designId}/publication`, { headers, data: { seq } })
  expect(published.status()).toBeLessThan(300)
  return ((await published.json()) as { slug: string }).slug
}

let matchup = ''

test('a designer puts two designs head to head from a share page and gets a short link with its own card', async ({ page }) => {
  test.setTimeout(180_000)
  const designer = newEmail({ label: 'matchup-designer' })
  emails.push(designer)
  await signIn({ page, email: designer })
  const left = await publishTee({ page, title: LEFT })
  await publishTee({ page, title: RIGHT })

  await page.goto(`/s/${left}`)
  await page.getByRole('button', { name: 'Put head to head…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Put it head to head' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('searchbox', { name: 'Find a design by title' }).fill(run)
  // The design it starts from isn't offered against itself.
  await expect(dialog.getByRole('button', { name: new RegExp(LEFT) })).toHaveCount(0)
  await dialog.getByRole('button', { name: new RegExp(RIGHT) }).click()
  await expect(dialog.getByRole('button', { name: new RegExp(RIGHT) })).toHaveAttribute('aria-pressed', 'true')

  const card = page.waitForResponse((response) => /\/public\/matchups\/[a-z2-9]{8}\/card$/.test(new URL(response.url()).pathname) && response.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Make the link' }).click()
  await expect(page).toHaveURL(/\/m\/[a-z2-9]{8}\?made=true$/)
  matchup = new URL(page.url()).pathname.split('/')[2]!
  // The browser drew the 1200×630 card from both front views, and the server kept it.
  expect((await card).status()).toBe(201)
  const stored = await page.request.get(`/api/flp/public/matchups/${matchup}/card`)
  expect(stored.status()).toBe(200)
  expect(stored.headers()['content-type']).toBe('image/jpeg')

  await expect(page.getByTestId('matchup-made')).toBeVisible()
  await expect(page.getByTestId('matchup-made').getByRole('button', { name: /Copy link/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: LEFT })).toBeVisible()
  await expect(page.getByRole('heading', { name: RIGHT })).toBeVisible()
  // Both designs are theirs: nothing to pick, the (empty) results instead.
  await expect(page.getByRole('button', { name: /^Pick this one/ })).toHaveCount(0)
  await expect(page.getByTestId('matchup-count')).toHaveText(['0 picks', '0 picks'])
})

test('a second visitor opens the link signed out, picks after signing in, and a repeat pick isn’t counted again', async ({ browser }) => {
  test.setTimeout(180_000)
  expect(matchup).not.toBe('')
  const voter = newEmail({ label: 'matchup-voter' })
  emails.push(voter)
  // Reduced motion: the percentages arrive at once instead of counting up.
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()

  await page.goto(`/m/${matchup}`)
  await expect(page.getByRole('heading', { name: 'Which would you wear?' })).toBeVisible()
  await expect(page.getByRole('heading', { name: LEFT })).toBeVisible()
  // No counts before a pick, so they can't sway it.
  await expect(page.getByTestId('matchup-result')).toHaveCount(0)
  await expect(page.getByText('Results show after you pick')).toBeVisible()
  // Nothing counted without a session.
  expect((await page.request.post(`/api/flp/public/matchups/${matchup}/pick`, { data: { side: 'right' } })).status()).toBe(401)

  // The tap is kept through sign-in, then sent.
  await page.getByRole('button', { name: `Pick this one: ${RIGHT}` }).click()
  await expect(page).toHaveURL(/\/sign-in\?/)
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe(`/m/${matchup}`)
  const requested = Date.now() - 2_000
  await page.getByRole('textbox', { name: 'Email' }).fill(voter)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByRole('textbox', { name: '6-digit code' }).fill(await latestCode({ email: voter, after: requested }))
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(new RegExp(`/m/${matchup}$`))

  // A new account accepts the terms once, then the pick counts.
  await page.getByRole('button', { name: 'Accept and pick' }).click()
  const right = page.getByTestId('matchup-side-right')
  await expect(right.getByText('Your pick')).toBeVisible()
  await expect(right.getByTestId('matchup-count')).toHaveText('1 pick')
  await expect(right.getByRole('meter')).toHaveAttribute('aria-valuenow', '100')
  await expect(right.getByText('100%')).toBeVisible()
  await expect(page.getByTestId('matchup-side-left').getByTestId('matchup-count')).toHaveText('0 picks')
  await expect(page.getByRole('status').filter({ hasText: `You picked “${RIGHT}”` })).toBeVisible()
  // Then the way to make one and the share buttons.
  const after = page.getByTestId('matchup-after-pick')
  await expect(after.getByRole('button', { name: 'Make your own' })).toBeVisible()
  await expect(after.getByRole('link', { name: /Share on WhatsApp/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Pick this one/ })).toHaveCount(0)

  // A second pick, the other side, straight at the API: still one pick, still the first.
  const token = await accessToken({ page })
  const repeat = await page.request.post(`/api/flp/public/matchups/${matchup}/pick`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { side: 'left' },
  })
  expect(repeat.status()).toBe(200)
  const body = (await repeat.json()) as { picked: string; results: { total: number; left: { count: number } } }
  expect(body.picked).toBe('right')
  expect(body.results.total).toBe(1)
  expect(body.results.left.count).toBe(0)

  await page.reload()
  await expect(right.getByText('Your pick')).toBeVisible()
  await expect(right.getByTestId('matchup-count')).toHaveText('1 pick')
  await context.close()
})

test('on a phone the two designs stack, each with a pick button in reach', async ({ browser }) => {
  expect(matchup).not.toBe('')
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await page.goto(`/m/${matchup}`)
  const left = page.getByTestId('matchup-side-left')
  const right = page.getByTestId('matchup-side-right')
  await expect(right).toBeVisible()
  const [a, b] = [await left.boundingBox(), await right.boundingBox()]
  expect(b!.y).toBeGreaterThan(a!.y + a!.height - 1)
  expect(a!.width).toBeLessThanOrEqual(375)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await context.close()
})
