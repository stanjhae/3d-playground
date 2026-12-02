import { type Page, expect, test } from '@playwright/test'

import { HOUSE_COPY } from '../src/lib/house-copy'
import { chooseTool, deleteAccounts, expectSaved, newEmail, panelCanvas, signIn } from './helpers'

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
  await layouts.getByRole('button', { name: /^Club crest/ }).click()

  const rail = page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth })
  await expect(rail.getByRole('button', { name: /^EST\. 2026 ?, grouped$/ })).toBeVisible()
  await expect(page.getByRole('toolbar', { name: '2 items actions' })).toBeVisible()
  // Once something is on the garment, the layouts make way; one Undo takes it all away.
  await expect(layouts).toHaveCount(0)
  await page.getByRole('button', { name: /^Undo/ }).click()
  await expect(rail.getByRole('button', { name: /^EST\. 2026/ })).toHaveCount(0)
  await expect(layouts).toBeVisible()

  // Added again, it is saved with its group.
  await layouts.getByRole('button', { name: /^Club crest/ }).click()
  await expectSaved({ page })
  await page.reload()
  await expect(rail.getByRole('button', { name: /^EST\. 2026 ?, grouped$/ })).toBeVisible()
})

/** A point on the front panel, from percent of the panel (y runs bottom-up). */
async function onFront({ page, x, y }: { page: Page; x: number; y: number }) {
  const box = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  return { x: box.x + (box.width * x) / 100, y: box.y + (box.height * (100 - y)) / 100 }
}

test('a layout’s words open from the canvas, and clicking away from them never leaves ink', async ({ page }) => {
  const email = newEmail({ label: 'starter-edit' })
  emails.push(email)
  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  // A new design starts on Draw; a layout is words and marks, so the text tools show.
  await page.getByRole('region', { name: 'Start from a layout' }).getByRole('button', { name: /^Club crest/ }).click()
  await expect(page.getByRole('radiogroup', { name: 'Tools' }).getByRole('radio', { name: 'Text', exact: true })).toHaveAttribute('aria-checked', 'true')

  // One click picks the group; a second goes inside it to the words, open for typing.
  await page.keyboard.press('Escape')
  const words = await onFront({ page, x: 50, y: 36 })
  await page.mouse.click(words.x, words.y)
  await expect(page.getByRole('toolbar', { name: '2 items actions' })).toBeVisible()
  await page.mouse.click(words.x, words.y)
  await expect(page.getByRole('textbox', { name: HOUSE_COPY.type }).and(page.locator(':not([data-type-field])'))).toHaveValue('EST. 2026')
  await page.keyboard.press('Escape')

  // With Draw on and the words picked, a click on bare cloth lets them go; the next one draws.
  await chooseTool({ page, tool: 'Draw' })
  await page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth }).getByRole('button', { name: /^EST\. 2026/ }).click()
  // What the 3D view says is on the garment.
  const preview = page.locator('#studio-scene-description')
  const bare = await onFront({ page, x: 20, y: 12 })
  await page.mouse.click(bare.x, bare.y)
  await expect(preview).toContainText('EST. 2026')
  await expect(preview).not.toContainText('drawing')
  await page.mouse.click(bare.x, bare.y)
  await expect(preview).toContainText('1 drawing')
})
