import { type APIRequestContext, type Page, expect, test } from '@playwright/test'

import { TINY_JPEG } from '../src/lib/image-fixtures'
import { PUBLIC_RENDER_KINDS } from '../src/lib/flp-api/render-kinds.mjs'
import { deleteAccounts, expectSaved, latestCode, newEmail, openPanel, signIn } from './helpers'

/**
 * Collaborator feedback, 5 Dec (points 9–12): the ⓘ beside each download,
 * Compare two as a button and a dismissible promo on Vote, Make your own
 * leading a shared page, and the buying questions off in the consumer
 * version (`VITE_FLP_BUY_INTENT` unset).
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** A signed-in owner's new tee, published through the API with tiny renders. */
async function publishTee({ page, request }: { page: Page; request: APIRequestContext }) {
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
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
  expect(published.status()).toBeLessThan(300)
  return ((await published.json()) as { slug: string }).slug
}

test('Vote: Compare two is a button by the heading, and the promo card dismisses for good', async ({ page }) => {
  await page.goto('/vote')
  await expect(page.getByRole('heading', { name: 'Vote', exact: true })).toBeVisible()

  const promo = page.getByTestId('compare-promo')
  await expect(promo).toBeVisible()
  await expect(promo).toContainText('Can’t choose?')

  // The header pill goes to compare and back.
  const toggle = page.getByTestId('compare-toggle')
  await expect(toggle).toHaveAccessibleName('Compare two')
  await toggle.click()
  await expect(page).toHaveURL(/\/vote\?mode=compare/)
  await expect(promo).toHaveCount(0)
  await expect(toggle).toHaveAccessibleName('Back to the list')
  await toggle.click()
  await expect(page).not.toHaveURL(/mode=compare/)

  // The promo's own button also opens compare; it says "Try it", so "Compare two" isn't on the page twice.
  await promo.getByRole('link', { name: 'Try it' }).click()
  await expect(page).toHaveURL(/\/vote\?mode=compare/)
  await page.getByTestId('compare-toggle').click()

  // Dismissed, it stays gone after a reload.
  await promo.getByRole('button', { name: 'Dismiss' }).click()
  await expect(promo).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Vote', exact: true })).toBeVisible()
  await expect(page.getByTestId('compare-toggle')).toBeVisible()
  await expect(page.getByTestId('compare-promo')).toHaveCount(0)
})

test('signed out, Compare two shows the pair; a pick asks for sign-in and is recorded after it', async ({ page, browser, request }) => {
  test.setTimeout(150_000)
  const owner = newEmail({ label: 'compare-owner' })
  const picker = newEmail({ label: 'compare-picker' })
  emails.push(owner, picker)
  await signIn({ page, email: owner })
  await publishTee({ page, request })
  // Back to My Studio for the second: the first left the page in the studio.
  await page.goto('/studio')
  await publishTee({ page, request })

  const context = await browser.newContext()
  const visitor = await context.newPage()
  await visitor.goto('/vote?mode=compare')

  // Two designs with their pictures and names, and no sign-in prompts in the way.
  const picks = visitor.getByRole('button', { name: /Pick this one$/ })
  await expect(picks).toHaveCount(2)
  // Each card is one button named by what it shows, its design's name then the
  // Pick label (so voice control finds it by either), side by side at any width.
  await expect(picks.nth(0)).toHaveAccessibleName(/^.+ Pick this one$/)
  await expect(picks.nth(0).locator('img')).toHaveCount(1)
  await expect(picks.nth(1).locator('img')).toHaveCount(1)
  await expect(visitor.getByRole('link', { name: 'Sign in to vote' })).toHaveCount(0)
  await expect(visitor.getByText('to compare two designs')).toHaveCount(0)

  // Picking asks for sign-in, carrying the pick.
  await picks.nth(1).click()
  await expect(visitor).toHaveURL(/\/sign-in\?returnTo=/)
  const returnTo = new URL(visitor.url()).searchParams.get('returnTo')!
  expect(returnTo).toMatch(/^\/vote\?mode=compare&left=[^&]+&right=[^&]+&chosen=[^&]+$/)

  // Back from sign-in, the pick is sent once and the next pair shows.
  const requested = Date.now() - 2_000
  await visitor.getByRole('textbox', { name: 'Email' }).fill(picker)
  await visitor.getByRole('button', { name: 'Email me a code' }).click()
  const code = await latestCode({ email: picker, after: requested })
  await visitor.getByRole('textbox', { name: '6-digit code' }).fill(code)
  const recorded = visitor.waitForResponse(
    (response) => new URL(response.url()).pathname.endsWith('/public/compare') && response.request().method() === 'POST',
  )
  await visitor.getByRole('button', { name: 'Sign in' }).click()
  const answer = await recorded
  expect(answer.status()).toBe(200)
  expect(answer.request().postDataJSON()).toMatchObject({ chosen: new URLSearchParams(returnTo.split('?')[1]).get('chosen') })
  await expect(visitor.getByRole('status').filter({ hasText: 'Your pick counted.' })).toBeVisible()
  await expect(visitor).toHaveURL(/\/vote\?mode=compare$/)
  await context.close()
})

test('each download has an ⓘ that opens by click or keyboard and gives focus back on Esc', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'download-info' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  await openPanel({ page, name: 'Publish' })

  for (const name of ['About PNG', 'About GLB', 'About PDF']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  }

  // Click: the panel says what the file is and what it's for.
  const glb = page.getByRole('button', { name: 'About GLB', exact: true })
  await glb.click()
  const panel = page.getByRole('dialog', { name: 'About 3D model (GLB)' })
  await expect(panel).toContainText('The 3D garment with its print on it.')
  await expect(panel).toContainText('Blender')
  await expect(glb).toHaveAttribute('aria-expanded', 'true')

  // Esc closes it and focus goes back to the ⓘ.
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(glb).toBeFocused()

  // Keyboard: Enter opens, focus moves in, Got it closes back to the ⓘ.
  const pdf = page.getByRole('button', { name: 'About PDF', exact: true })
  await pdf.focus()
  await page.keyboard.press('Enter')
  const pdfPanel = page.getByRole('dialog', { name: 'About Spec sheet (PDF)' })
  await expect(pdfPanel).toContainText('sampling draft')
  await expect(pdfPanel.getByRole('button', { name: 'Got it' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(pdfPanel).toHaveCount(0)
  await expect(pdf).toBeFocused()

  // A press elsewhere closes it too.
  await page.getByRole('button', { name: 'About PNG', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'About Image (PNG)' })).toBeVisible()
  await page.getByTestId('download-files').getByText('Download files').click()
  await expect(page.getByRole('dialog', { name: 'About Image (PNG)' })).toHaveCount(0)
})

test('a shared page leads with Make your own, and feedback after a vote asks no buying questions', async ({ page, browser, request }) => {
  test.setTimeout(150_000)
  const owner = newEmail({ label: 'growth-owner' })
  const voter = newEmail({ label: 'growth-voter' })
  emails.push(owner, voter)
  await signIn({ page, email: owner })
  const slug = await publishTee({ page, request })

  const context = await browser.newContext()
  const visitor = await context.newPage()
  await signIn({ page: visitor, email: voter, returnTo: `/s/${slug}` })

  // Make your own leads the first row, before Copy link.
  const share = visitor.getByRole('group', { name: 'Share', exact: true })
  const make = share.getByRole('link', { name: 'Make your own' })
  await expect(make).toHaveAttribute('href', '/create')
  await expect(make).toHaveClass(/flv-cta/)
  const order = await share.locator('a, button').evaluateAll((items) => items.slice(0, 2).map((item) => item.textContent?.trim()))
  expect(order[0]).toBe('Make your own')

  // A first vote asks for the terms once, then counts.
  await visitor.getByRole('button', { name: 'Vote', exact: true }).click()
  await visitor.getByRole('button', { name: 'Accept and vote' }).click()

  const feedback = visitor.getByRole('region', { name: 'Tell the designer more' })
  await expect(feedback).toBeVisible()
  await expect(feedback.getByText('Would you wear it?')).toBeVisible()
  await expect(feedback.getByText('What would you pay?')).toHaveCount(0)
  await expect(feedback.getByText('Your size, if you want')).toHaveCount(0)

  await feedback.getByRole('button', { name: 'Yes', exact: true }).click()
  const sent = visitor.waitForRequest((req) => req.url().endsWith(`/public/${slug}/feedback`) && req.method() === 'POST')
  await feedback.getByRole('button', { name: 'Save feedback' }).click()
  // No size; the band the API needs is "no price given".
  expect((await sent).postDataJSON()).toMatchObject({ wouldWear: true, priceBand: 'skip', size: null })
  await expect(feedback.getByRole('button', { name: 'Saved' })).toBeVisible()

  // The owner's summary shows responses, not price totals.
  await page.goto(`/s/${slug}`)
  const summary = page.getByRole('region', { name: 'Feedback on this version' })
  await expect(summary).toContainText('1 response, 1 would wear it.')
  await expect(summary).not.toContainText('Not buying')
  await context.close()
})
