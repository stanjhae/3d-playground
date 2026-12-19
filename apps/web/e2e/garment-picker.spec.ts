import { expect, test } from '@playwright/test'

import { createTee } from './garment-step'
import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('the new-design page is a heading and the garments you can make, nothing else to choose between', async ({ page }) => {
  const email = newEmail({ label: 'picker-tiles' })
  emails.push(email)
  await signIn({ page, email, returnTo: '/studio?new=1' })

  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: 'Pick a garment' })).toBeVisible()
  const tiles = main.locator('[data-garment-tile]')
  await expect(tiles).toHaveCount(15)
  // Every control on the page is a garment: no example, no sketch, no Create button, no links below (client review, 17 Dec).
  await expect(main.getByRole('button')).toHaveCount(15)
  await expect(main.getByRole('link')).toHaveCount(0)
  await expect(main.getByText(/Coming soon|Cap|Tote bag|Beanie/)).toHaveCount(0)
  // Each shows its own picture (client photo 2).
  await expect(main.locator('[data-garment-tile="tee"] [data-garment-picture="tee"]')).toBeVisible()
})

test('in a saved design, the Garment step shows the garment it is and a Beta note, with no locked tiles and no second way to start a design', async ({ page }) => {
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

  // New designs start in My Studio, and the pieces, the sketch and the strain map live in their own steps.
  await expect(chosen.getByRole('link')).toHaveCount(0)
  await expect(chosen.getByRole('button')).toHaveCount(0)
  const tools = page.locator('[data-studio-part="tools"]')
  await expect(tools.getByRole('switch', { name: 'Pattern' })).toHaveCount(0)
  await expect(tools.getByRole('button', { name: /^(Pattern|Edit sketch|Edit the sketch|Draw it as a sketch|Strain map)$/ })).toHaveCount(0)
  await expect(tools.getByTestId('shape-rail')).toBeVisible()
})
