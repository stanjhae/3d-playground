import { expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, publishWithPlaceholders, signIn, createTee } from './helpers'

/**
 * Colourways (2 Dec): a designer offers one design in more than one
 * colourway, switches the views between them and publishes; on the share
 * page a visitor switches between them, and a signed-in voter picks a
 * favourite, counted under each swatch. The vote is unchanged.
 */

const emails: string[] = []
let slug = ''

test.describe.configure({ mode: 'serial' })

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('a designer adds, names and switches colourways, then publishes them', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'colourways-owner' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=design/)
  const title = page.getByRole('textbox', { name: 'Design name' })
  await title.fill('Colourway tee')
  await title.press('Enter')
  await expectSaved({ page })

  // Colour versions for voters are set on the Publish step (client review, 21 Dec).
  await page.locator('[data-studio-part="header"]').getByRole('button', { name: 'Publish', exact: true }).click()
  const colourways = page.getByTestId('colourways')
  await colourways.getByRole('button', { name: 'Add colourway' }).click()

  // The first one added also names the design as drawn, and is shown.
  const shown = colourways.getByRole('radiogroup', { name: 'Colourway shown' })
  await expect(shown.getByRole('radio')).toHaveText(['Original', 'Colourway 2'])
  await expect(shown.getByRole('radio', { name: 'Colourway 2' })).toHaveAttribute('aria-checked', 'true')

  const name = colourways.getByRole('textbox', { name: 'Colourway name' })
  await name.fill('Midnight')
  await name.press('Enter')
  await expect(shown.getByRole('radio', { name: 'Midnight' })).toBeVisible()

  // The stage switches between them too.
  const stageSwitch = page.getByTestId('colourway-switch')
  await expect(stageSwitch.getByRole('radio')).toHaveCount(2)
  await stageSwitch.getByRole('radio', { name: 'Original' }).click()
  await expect(shown.getByRole('radio', { name: 'Original' })).toHaveAttribute('aria-checked', 'true')

  // Undo takes back the rename, as any edit.
  await page.keyboard.press('ControlOrMeta+z')
  await expect(shown.getByRole('radio', { name: 'Colourway 2' })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(shown.getByRole('radio', { name: 'Midnight' })).toBeVisible()

  await expectSaved({ page })
  slug = await publishWithPlaceholders({ page })
})

test('visitors switch colourways, and a voter picks a favourite', async ({ browser }) => {
  test.setTimeout(120_000)
  const visitor = await browser.newPage()
  await visitor.goto(`/s/${slug}`)
  const section = visitor.getByTestId('share-colourways')
  const swatches = section.getByRole('radiogroup', { name: 'Colourway shown' })
  await expect(swatches.getByRole('radio')).toHaveCount(2)
  await expect(swatches.getByRole('radio', { name: /Original/ })).toHaveAttribute('aria-checked', 'true')
  await swatches.getByRole('radio', { name: /Midnight/ }).click()
  await expect(swatches.getByRole('radio', { name: /Midnight/ })).toHaveAttribute('aria-checked', 'true')
  await expect(section.getByText('to pick your favourite colourway.')).toBeVisible()
  // The vote is where it was.
  await expect(visitor.getByRole('link', { name: 'Sign in to vote' })).toBeVisible()
  await visitor.close()

  const page = await browser.newPage()
  const email = newEmail({ label: 'colourways-voter' })
  emails.push(email)
  await signIn({ page, email, returnTo: `/s/${slug}` })
  await page.goto(`/s/${slug}`)
  const voterSection = page.getByTestId('share-colourways')
  await voterSection.getByRole('radio', { name: /Midnight/ }).click()
  const pick = voterSection.getByRole('button', { name: 'Pick Midnight as my favourite' })
  await pick.click()
  // A new account accepts the terms first, as it does to vote.
  await voterSection.getByRole('button', { name: 'Accept and pick' }).click()
  await expect(voterSection.getByRole('button', { name: 'Midnight is your favourite' })).toHaveAttribute('aria-pressed', 'true')
  await expect(voterSection.getByRole('radio', { name: /Midnight/ })).toContainText('1 pick · yours')
  await expect(voterSection.getByTestId('colourway-total')).toHaveText('1 pick for a favourite')

  // Picks survive a reload, and taking one back clears it.
  await page.reload()
  await expect(page.getByTestId('share-colourways').getByRole('radio', { name: /Original/ })).toContainText('0 picks')
  await page.getByTestId('share-colourways').getByRole('radio', { name: /Midnight/ }).click()
  await page.getByRole('button', { name: 'Midnight is your favourite' }).click()
  await expect(page.getByTestId('colourway-total')).toHaveText('No favourite picked yet')
  await page.close()
})
