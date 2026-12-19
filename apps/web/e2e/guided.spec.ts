import { type Page, expect, test } from '@playwright/test'

import { createTee } from './garment-step'
import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/** Every tool is on hand: there is no Guided or Pro mode (folded in, 1 Dec). */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function savedSeq({ page }: { page: Page }) {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return ((await response.json()) as { head: { seq: number } }).head.seq
  }, designId)
}

test('a new design from My Studio opens on Draw, and every tool is there without a mode switch', async ({ page }) => {
  const email = newEmail({ label: 'guided' })
  emails.push(email)
  await page.setViewportSize({ width: 1366, height: 768 })
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  await expect(page).toHaveURL(/step=design/)

  // The brush: any colour, one Size slider, opacity and a soft edge (Pro folded in, 1 Dec).
  // The hex code sits behind a small toggle in the colour grid (client photos 7, 8, 11 Dec).
  await expect(page.getByRole('switch', { name: 'Pro tools' })).toHaveCount(0)
  const hex = page.getByRole('textbox', { name: 'Brush colour: hex' })
  await expect(hex).toBeHidden()
  await page.getByRole('button', { name: 'Brush colour: hex code' }).click()
  await expect(hex).toBeVisible()
  for (const name of ['Size', 'Opacity', 'Soft edge']) {
    await expect(page.getByRole('slider', { name, exact: true })).toBeVisible()
  }

  // A placed word: exact numbers, position and Copy to other side.
  await page.getByRole('radiogroup', { name: 'Tools' }).getByRole('radio', { name: 'Text' }).click()
  await page.getByPlaceholder('Your text').fill('HI')
  await page.getByPlaceholder('Your text').press('Enter')
  await expectSaved({ page })
  const before = await savedSeq({ page })
  await expect(page.getByRole('textbox', { name: 'Rotate, degrees' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Position X, percent of panel' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy to other side' })).toBeVisible()

  // Named checkpoints in History; the old browser-only Quick save is gone.
  const history = page.getByRole('complementary', { name: 'Version history' })
  await history.getByRole('button', { name: 'Show' }).click()
  await expect(history.getByRole('button', { name: 'Save checkpoint' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save this look' })).toHaveCount(0)

  // Showing tools changes nothing saved.
  expect(await savedSeq({ page })).toBe(before)
})
