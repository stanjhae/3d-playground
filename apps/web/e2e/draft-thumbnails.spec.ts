import { type Page, expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * My Studio cards show the garment in 3D for drafts too (collaborator
 * point 13): once an edit is saved, the studio stores a private front
 * still, and the card shows it instead of the flat drawing.
 */

const emails: string[] = []
const EVIDENCE = Boolean(process.env.DRAFT_THUMBNAIL_EVIDENCE)

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const isThumbnailUpload = (response: { url: () => string; request: () => { method: () => string } }) =>
  /\/api\/flp\/designs\/[^/]+\/thumbnail$/.test(new URL(response.url()).pathname) && response.request().method() === 'POST'

async function editedDraft({ page, label, button }: { page: Page; label: RegExp; button: string }) {
  await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Create' }).click()
  await page.getByRole('radiogroup', { name: 'Garment' }).getByRole('radio', { name: label }).click({ timeout: 20_000 })
  await page.getByRole('button', { name: button }).click({ timeout: 20_000 })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  await expect(page.getByRole('img', { name: '3D preview' })).toBeAttached({ timeout: 30_000 })

  // An edit: once its save lands and the studio is quiet, its still is stored.
  const url = new URL(page.url())
  url.searchParams.set('step', 'color')
  await page.goto(url.toString())
  await expectSaved({ page })
  const stored = page.waitForResponse(isThumbnailUpload, { timeout: 60_000 })
  await page.getByRole('button', { name: 'Oxblood' }).first().click()
  await expectSaved({ page })
  const upload = await stored
  expect(upload.status()).toBe(200)
  expect(await upload.json()).toMatchObject({ saved: true })
}

async function expectDraftCard({ page, name }: { page: Page; name: string | RegExp }) {
  const card = page.getByRole('listitem').filter({ has: page.getByRole('link', { name }) })
  const thumbnail = card.locator('[data-thumbnail]')
  await expect(thumbnail).toHaveAttribute('data-thumbnail', 'draft', { timeout: 30_000 })
  const image = thumbnail.locator('img')
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(240)
  // The owner's own still, read through a URL signed for them: never a public render path.
  expect(await image.getAttribute('src')).toMatch(/\/thumbs\/v\d+\.(webp|png)\?token=/)
  return card
}

test('an edited draft tee and dress show the garment in 3D on their cards', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'draft-thumbs' })
  emails.push(email)
  await signIn({ page, email })

  await editedDraft({ page, label: /^Tee/, button: 'Create a T-shirt' })
  await page.getByRole('link', { name: 'Back to My Studio' }).click()
  await expectDraftCard({ page, name: /^Untitled (tee|T-shirt)/ })

  await editedDraft({ page, label: /^Dress/, button: 'Create a dress' })
  await page.getByRole('link', { name: 'Back to My Studio' }).click()
  await expectDraftCard({ page, name: 'Untitled dress' })

  // A design whose still was never stored (made before stills, or the
  // upload failed) keeps the flat drawing until it is next opened.
  await page.route('**/api/flp/designs/*/thumbnail', (route) =>
    route.request().method() === 'POST' ? route.abort('connectionreset') : route.continue(),
  )
  await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Create' }).click()
  await page.getByRole('radiogroup', { name: 'Garment' }).getByRole('radio', { name: /^Tee/ }).click({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click({ timeout: 20_000 })
  await expectSaved({ page })
  await page.getByRole('link', { name: 'Back to My Studio' }).click()
  const cards = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: /^Untitled (tee|T-shirt)/ }) })
  await expect(cards.locator('[data-thumbnail="still"]')).toHaveCount(1, { timeout: 30_000 })
  await expect(cards.locator('[data-thumbnail="draft"]')).toHaveCount(1)

  if (EVIDENCE) {
    await page.getByRole('list').first().screenshot({ path: '../../docs/evidence/draft-thumbnails-cards.png' })
  }
})
