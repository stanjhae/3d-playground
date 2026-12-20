import { expect, test } from '@playwright/test'

import { HOUSE_COPY } from '../src/lib/house-copy'
import { chooseTool, deleteAccounts, expectSaved, newEmail, signIn, createTee } from './helpers'

/**
 * The toolbar beside a selected word (1 Dec): its words, font and colour
 * are changed right there, Esc closes a menu without letting go of the
 * word, and a locked word keeps only Unlock.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('a word is restyled, retyped and locked from the toolbar beside it', async ({ page }) => {
  const email = newEmail({ label: 'selection-bar' })
  emails.push(email)
  await page.setViewportSize({ width: 1366, height: 768 })
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill('ATELIER')
  await page.getByPlaceholder('Your text').press('Enter')

  const bar = page.getByRole('toolbar', { name: 'ATELIER actions' })
  await expect(bar).toBeVisible()
  // Never cut off by the panel's edge: the whole bar is on screen.
  const box = (await bar.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(1366)
  // Kept within the flat sides (studio workspace audit, 2 Dec): never over the tools beside them.
  const sides = (await page.locator('[data-toolbar-bounds]').boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(sides.x)
  expect(box.x + box.width).toBeLessThanOrEqual(sides.x + sides.width)
  // Nor over the side it is on's own zoom, now below the side rather than on it.
  const zoom = (await page.getByRole('group', { name: 'Front zoom' }).boundingBox())!
  const frame = (await page.locator('[data-panel-frame="front"]').boundingBox())!
  expect(zoom.y).toBeGreaterThanOrEqual(frame.y + frame.height - 1)

  // Font: a menu of faces, each in itself; Esc closes it and keeps the word.
  await bar.getByRole('button', { name: /^Font of ATELIER: / }).click()
  const fonts = page.getByRole('dialog', { name: 'Font of ATELIER' })
  await fonts.getByRole('button', { name: 'Marker', exact: true }).click()
  await expect(bar.getByRole('button', { name: 'Font of ATELIER: Marker' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(fonts).toHaveCount(0)
  await expect(bar.getByRole('button', { name: 'Font of ATELIER: Marker' })).toBeFocused()
  await expect(bar).toBeVisible()

  // Colour: the swatches and any colour.
  await bar.getByRole('button', { name: 'Colour of ATELIER' }).click()
  const colours = page.getByRole('dialog', { name: 'Colour of ATELIER' })
  await expect(colours.getByRole('button', { name: 'Word colour: more colours' })).toBeVisible()
  // The palette's columns open inside the popover, which stays on the screen however it is opened.
  for (const reopened of [false, true]) {
    if (reopened) {
      await page.keyboard.press('Escape')
      await bar.getByRole('button', { name: 'Colour of ATELIER' }).click()
    } else {
      await colours.getByRole('button', { name: 'Tints & shades' }).click()
    }

    await expect(colours.getByRole('button', { name: 'Light teal', exact: true })).toBeAttached()
    const popover = (await colours.boundingBox())!
    expect(popover.y).toBeGreaterThanOrEqual(0)
    expect(popover.y + popover.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  }

  await colours.getByRole('button', { name: 'Navy', exact: true }).click()
  await expect(colours.getByRole('button', { name: 'Navy', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // A press elsewhere closes it.
  await page.mouse.click(5, 5)
  await expect(colours).toHaveCount(0)

  // Edit text: the word opens on the cloth, all of it selected, so typing replaces it.
  await bar.getByRole('button', { name: 'Edit the words of ATELIER' }).click()
  const word = page.getByRole('textbox', { name: HOUSE_COPY.type }).and(page.locator(':not([data-type-field])'))
  await expect(word).toBeFocused()
  await expect(word).toHaveValue('ATELIER')
  await page.keyboard.type('MAISON')
  await page.keyboard.press('Enter')
  const renamed = page.getByRole('toolbar', { name: 'MAISON actions' })
  await expect(renamed).toBeVisible()

  // Locked, only Unlock is left beside it; unlocking brings the rest back.
  await renamed.getByRole('button', { name: 'Lock MAISON' }).click()
  const unlock = renamed.getByRole('button', { name: 'Unlock MAISON' })
  await expect(unlock).toHaveAttribute('aria-pressed', 'true')
  await expect(renamed.getByRole('button')).toHaveCount(1)
  await unlock.click()
  await expect(renamed.getByRole('button', { name: 'Remove MAISON' })).toBeVisible()
})
