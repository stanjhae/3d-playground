import { expect, test } from '@playwright/test'

import { deleteAccounts, drawStroke, expectSaved, newEmail, publishWithPlaceholders, signIn } from './helpers'

/**
 * Refresh pictures: a design published before the studio's current look
 * (its pictures record no studio version) offers its owner "Refresh
 * pictures" in the publish panel. Refreshing re-draws them with the real
 * studio and swaps them in over the same version: the link, the version and
 * the published date stay, and the public pictures change. The old
 * publication is made the way an old tab made it: through the API with no
 * `stillVersion`, so its pictures read as old.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type PublicPayload = { slug: string; seq: number; publishedAt: string; renders: Record<string, string> }

test('an owner refreshes old published pictures without changing the link, version or date', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'refresh-pictures' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=design/)
  const designId = new URL(page.url()).searchParams.get('cloud')!
  await drawStroke({ page, panel: 'Front' })
  await expectSaved({ page })

  const slug = await publishWithPlaceholders({ page })
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)
  const headers = { Authorization: `Bearer ${token}` }
  const ownerView = async () =>
    ((await (await page.request.get(`/api/flp/designs/${designId}/publication`, { headers })).json()) as {
      publication: { picturesOutdated?: boolean; seq: number }
    }).publication
  const publicView = async () => (await (await page.request.get(`/api/flp/public/${slug}`)).json()) as PublicPayload
  const frontBytes = async () => (await page.request.get(`/api/flp/public/${slug}/image`)).body()

  expect((await ownerView()).picturesOutdated).toBe(true)
  const before = await publicView()
  const oldFront = await frontBytes()

  // Only the owner's authorised upload path can replace pictures.
  const anonymous = await page.request.post(`/api/flp/designs/${designId}/renders`, {
    data: { seq: before.seq, renders: [], stillVersion: 2 },
  })
  expect(anonymous.status()).toBe(401)

  await page.goto(`/create?cloud=${designId}&step=share`)
  await expectSaved({ page })
  const offer = page.getByTestId('refresh-pictures')
  await expect(offer).toContainText('Its link, votes and published date stay the same.')
  await offer.getByRole('button', { name: 'Refresh pictures' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Pictures refreshed.' })).toBeVisible({ timeout: 150_000 })
  await expect(offer).toHaveCount(0)

  // Same link, version and date; new pictures, and nothing left to refresh.
  const after = await publicView()
  expect(after.slug).toBe(before.slug)
  expect(after.seq).toBe(before.seq)
  expect(after.publishedAt).toBe(before.publishedAt)
  expect(Object.keys(after.renders)).toEqual(expect.arrayContaining(Object.keys(before.renders)))
  const newFront = await frontBytes()
  expect(newFront.length).toBeGreaterThan(0)
  expect(newFront.equals(oldFront)).toBe(false)
  expect((await ownerView()).picturesOutdated).toBe(false)

  // The share page shows them, and a reload offers no second refresh.
  await page.goto(`/s/${slug}`)
  await expect(page.getByRole('img', { name: /, front view$/ })).toBeVisible()
  await page.goto(`/create?cloud=${designId}&step=share`)
  await expectSaved({ page })
  await expect(page.getByTestId('publication-live')).toBeVisible()
  await expect(page.getByTestId('refresh-pictures')).toHaveCount(0)
})
