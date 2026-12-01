import { expect, test } from '@playwright/test'

import { HOUSE_COPY } from '../src/lib/house-copy'
import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Starter layouts (1 Dec): a blank garment offers a few to start from; one
 * adds ordinary, grouped words and marks in one undo step, and is saved.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('a blank tee offers layouts; one is added grouped, saved, and undone in one step', async ({ page }) => {
  const email = newEmail({ label: 'starters' })
  emails.push(email)
  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  const layouts = page.getByRole('region', { name: 'Start from a layout' })
  await expect(layouts.getByRole('button')).toHaveCount(6)
  await layouts.getByRole('button', { name: /^Start from Club crest/ }).click()

  const rail = page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth })
  await expect(rail.getByRole('button', { name: /^EST\. 2026 ?, grouped$/ })).toBeVisible()
  await expect(page.getByRole('toolbar', { name: '2 items actions' })).toBeVisible()
  // Once something is on the garment, the layouts make way; one Undo takes it all away.
  await expect(layouts).toHaveCount(0)
  await page.getByRole('button', { name: /^Undo/ }).click()
  await expect(rail.getByRole('button', { name: /^EST\. 2026/ })).toHaveCount(0)
  await expect(layouts).toBeVisible()

  // Added again, it is saved with its group.
  await layouts.getByRole('button', { name: /^Start from Club crest/ }).click()
  await expectSaved({ page })
  await page.reload()
  await expect(rail.getByRole('button', { name: /^EST\. 2026 ?, grouped$/ })).toBeVisible()
})
