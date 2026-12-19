import { readFile } from 'node:fs/promises'

import { expect, test } from '@playwright/test'

import { createTee } from './garment-step'
import { chooseTool, deleteAccounts, expectSaved, graphicTile, newEmail, openPanel, signIn } from './helpers'

/**
 * The virtual shoot (FLV2-09 pilot): on Preview, take shots of the design on
 * a figure and a backdrop, see them as a contact sheet beside the flat
 * artwork, download one or all, and answer the one question. Nothing is
 * rendered until "Take shots".
 */

// A pilot behind `VITE_FLP_SHOOT`: these run only against a build with it on,
// which the `all` flag profile (the default, playwright.config.ts) sets.
test.skip(
  process.env.VITE_FLP_SHOOT !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all',
  'The virtual shoot is off: set VITE_FLP_SHOOT=true or E2E_FLAGS=all',
)

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('take shots on a figure, compare them with the flat artwork, download, and rate', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'shoot' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  // Some artwork on the front, so there is a print to compare.
  await chooseTool({ page, tool: 'Graphics' })
  await graphicTile({ page, label: 'Ring of Fire' }).click()
  await expectSaved({ page })

  await openPanel({ page, name: 'Publish' })
  const panel = page.getByTestId('virtual-shoot')
  await expect(panel).toBeVisible()
  await expect(panel.getByText('Concept preview')).toBeVisible()
  await expect(panel).toContainText('A render of the design, not a photo of a made garment')
  // Nothing is shot until asked.
  await expect(page.getByTestId('shoot-contact-sheet')).not.toBeVisible()

  // The figure is the design's own, picked in Avatar: the shoot has no picker of its own.
  await expect(panel.getByLabel('Figure')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Go to Avatar' }).click()
  await expect(page.locator('#studio-avatar :focus')).toHaveCount(1)
  await page.getByRole('button', { name: 'Tall · Female' }).click()
  await expect(panel.getByTestId('virtual-shoot-figure')).toContainText('Tall · Female')
  // The stage's own backgrounds (client clip 14, 11 Dec), starting on the design's: White.
  await expect(panel.getByRole('radio', { name: 'White' })).toHaveAttribute('aria-checked', 'true')
  // A Background picked in the same column is the shoot's too (review of #556), until one is picked here.
  const background = page.getByRole('radiogroup', { name: 'Background' })
  await background.getByRole('radio', { name: 'Forest' }).click()
  await expect(panel.getByRole('radio', { name: 'Forest' })).toHaveAttribute('aria-checked', 'true')
  await panel.getByRole('radio', { name: 'Grey' }).click()
  await expect(panel.getByRole('radio', { name: 'Grey' })).toHaveAttribute('aria-checked', 'true')
  await background.getByRole('radio', { name: 'Beach' }).click()
  await expect(panel.getByRole('radio', { name: 'Grey' })).toHaveAttribute('aria-checked', 'true')
  await panel.getByRole('checkbox', { name: 'Side' }).uncheck()
  await expect(panel).toContainText('4 shots')

  await panel.getByRole('button', { name: 'Take shots' }).click()
  const sheet = page.getByRole('dialog', { name: 'Contact sheet' })
  await expect(sheet).toBeVisible({ timeout: 60_000 })

  const shots = sheet.getByRole('list', { name: 'Shots' }).getByRole('listitem')
  await expect(shots).toHaveCount(4)
  await expect(sheet.getByRole('img', { name: 'Front shot of the design' })).toBeVisible()
  await expect(sheet.getByRole('img', { name: 'Front detail shot of the design' })).toBeVisible()
  await expect(sheet.getByRole('img', { name: "The design's flat sides" })).toBeVisible()
  await expect(sheet).toContainText('A render of the design, not a photo of a made garment')

  // Each shot is a full-size PNG of its own.
  const size = await sheet.getByRole('img', { name: 'Back shot of the design' }).evaluate(async (image: HTMLImageElement) => {
    await image.decode()
    return { width: image.naturalWidth, height: image.naturalHeight }
  })
  expect(size).toEqual({ width: 1280, height: 1600 })

  const [one] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: 'Download Front shot' }).click()])
  expect(one.suggestedFilename()).toMatch(/^fashion-leader-[a-z0-9-]+-shoot-front-\d{4}-\d{2}-\d{2}\.png$/)
  const [all] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: 'Download all' }).click()])
  expect(all.suggestedFilename()).toMatch(/-shoot-contact-sheet-\d{4}-\d{2}-\d{2}\.png$/)
  const bytes = await readFile((await all.path())!)
  // A PNG, taller than it is wide: shots in rows, then the flats.
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
  expect(bytes.readUInt32BE(20)).toBeGreaterThan(bytes.readUInt32BE(16))

  // The one question, one tap.
  await expect(sheet.getByText('How useful are these shots, set beside the artwork?')).toBeVisible()
  await sheet.getByRole('button', { name: 'Needs more realism' }).click()
  await expect(sheet.getByTestId('shoot-rated')).toContainText('Needs more realism')
  // Focus follows the tap to the confirmation, not back to the page.
  await expect(sheet.getByTestId('shoot-rated')).toBeFocused()
  await expect(sheet.getByRole('status')).toHaveText(/Thanks, noted/)
  await expect(sheet.getByRole('button', { name: 'Useful for my work' })).toHaveCount(0)

  await sheet.getByRole('button', { name: 'Close contact sheet' }).click()
  await expect(sheet).not.toBeVisible()
  // Shooting changed nothing: the figure is still the one picked in Avatar.
  await expect(page.getByRole('button', { name: 'Tall · Female' })).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByRole('button', { name: 'View contact sheet' })).toBeVisible()
})
