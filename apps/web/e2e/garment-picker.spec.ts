import { expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, signIn, createTee } from './helpers'

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('Create shows the pieces still to come as Coming soon, and none of them can be picked', async ({ page }) => {
  const email = newEmail({ label: 'picker-soon' })
  emails.push(email)
  await signIn({ page, email, returnTo: '/studio?new=1' })

  const garments = page.getByRole('radiogroup', { name: 'Garment' })
  for (const name of ['Cap, coming soon', 'Tote bag, coming soon', 'Beanie, coming soon']) {
    const tile = garments.getByRole('radio', { name })
    await expect(tile).toBeDisabled()
    await expect(tile).toContainText('Coming soon')
  }
  // The garment you can make stays the one chosen.
  await expect(garments.getByRole('radio', { checked: true })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Create a T-shirt' })).toBeEnabled()
})

test('in a saved design, the Garment step shows the garment it is, one way to start another and a Beta note, with no locked tiles', async ({ page }) => {
  // Two trips into the studio and out; a loaded machine needs more than the default.
  test.setTimeout(180_000)
  const email = newEmail({ label: 'picker-locked' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+/)
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  await page.goto(`/create?cloud=${designId}&step=select`)
  await expectSaved({ page })

  // Client photo 4 (11 Dec): no gallery of garments it can't switch to.
  const chosen = page.getByTestId('garment-chosen')
  await expect(chosen.getByRole('heading', { name: 'Garment' })).toBeVisible()
  await expect(chosen).toContainText('Tee')
  await expect(page.getByRole('navigation', { name: 'Garment gallery' })).toHaveCount(0)
  await expect(page.getByLabel('Locked')).toHaveCount(0)
  await expect(chosen.locator('[data-beta-note]')).toContainText('Beta: still in development')
  // The header says so too.
  await expect(page.locator('[data-beta-badge]')).toBeVisible()

  // The one link starts a new design.
  await expect(chosen.getByRole('link', { name: 'Start a new design' })).toHaveCount(1)
  await chosen.getByRole('link', { name: 'Start a new design' }).click()
  await expect(page.getByRole('heading', { name: 'Start a new design' })).toBeVisible()
  // The picker shows each garment's picture (client photo 2).
  await expect(page.getByRole('radiogroup', { name: 'Garment' }).locator('[data-garment-picture="tee"]')).toBeVisible()
})
