import { expect, test } from '@playwright/test'

import { tapTile } from './garment-step'
import { chooseTool, deleteAccounts, newEmail, signIn, startDesign } from './helpers'

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/**
 * Client photo 3 (11 Dec): a new design opened on Text. The client's path:
 * a design left on Text, back to My Studio, then a new one. The studio kept
 * the last design's tool, and a new design opened on the Design step. Every
 * new design now opens on Garment with no tool picked.
 */
test('every new design opens on Garment with no tool picked, whatever the last design was left on', async ({ page }) => {
  // Two trips into the studio and out; a loaded machine needs more than the default.
  test.setTimeout(180_000)
  const email = newEmail({ label: 'opens-garment' })
  emails.push(email)
  await signIn({ page, email })

  const tools = page.getByRole('radiogroup', { name: 'Tools' })

  // The first design: Garment, the chosen garment's picture, and no tool checked.
  await tapTile({ page, garment: 'tee' })
  await expect(page.getByRole('heading', { name: 'Garment', exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Studio' }).getByRole('button', { name: 'Garment', exact: true })).toHaveAttribute('aria-current', 'true')
  await expect(tools.getByRole('radio', { checked: true })).toHaveCount(0)

  // Left on Text, as the client's was.
  await chooseTool({ page, tool: 'Text' })
  await expect(tools.getByRole('radio', { name: 'Text', exact: true })).toBeChecked()

  // A new design without leaving the app (a reload would forget the tool): Garment again, not Text.
  await page.getByRole('link', { name: 'Back to My Studio' }).click()
  await page.getByRole('link', { name: 'Create a design' }).click()
  await expect(page.getByRole('heading', { name: 'Pick a garment' })).toBeVisible()
  await startDesign({ page, garment: 'tee' })
  await expect(page.getByRole('heading', { name: 'Garment', exact: true })).toBeVisible()
  await expect(tools.getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(page.getByPlaceholder('Your text')).toHaveCount(0)
})
