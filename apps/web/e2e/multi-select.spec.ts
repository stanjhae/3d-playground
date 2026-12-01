import { type Page, expect, test } from '@playwright/test'

import { HOUSE_COPY } from '../src/lib/house-copy'
import { chooseTool, deleteAccounts, expectSaved, newEmail, panelCanvas, signIn } from './helpers'

/**
 * Several items at once (multi-select, 1 Dec): Shift-click adds one, a
 * drag-box on bare cloth picks those it touches, a drag moves them all as
 * one undo step, and Align, Delete and the inspector act on all of them.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const positionX = (page: Page) => page.getByRole('textbox', { name: 'Position X, percent of panel' })
const positionY = (page: Page) => page.getByRole('textbox', { name: 'Position Y, percent of panel' })

/** Picks a word from the layer list and puts it at x, y (percent of the panel). */
async function place({ page, word, x, y }: { page: Page; word: string; x: number; y: number }) {
  const rail = page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth })
  await rail.getByRole('button', { name: word, exact: true }).click()
  await positionX(page).fill(String(x))
  await positionX(page).press('Enter')
  await positionY(page).fill(String(y))
  await positionY(page).press('Enter')
}

/** A point on the front panel, from percent of the panel (y runs bottom-up). */
async function onFront({ page, x, y }: { page: Page; x: number; y: number }) {
  const box = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  return { x: box.x + (box.width * x) / 100, y: box.y + (box.height * (100 - y)) / 100 }
}

test('Shift-click, a drag-box and a group drag pick and move several items, and Delete removes them all', async ({ page }) => {
  const email = newEmail({ label: 'multi-select' })
  emails.push(email)
  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  await chooseTool({ page, tool: 'Text' })
  for (const word of ['ONE', 'TWO', 'THREE']) {
    await page.getByPlaceholder('Your text').fill(word)
    await page.getByPlaceholder('Your text').press('Enter')
  }

  await place({ page, word: 'ONE', x: 35, y: 75 })
  await place({ page, word: 'TWO', x: 50, y: 55 })
  await place({ page, word: 'THREE', x: 62, y: 35 })

  // Shift-click adds ONE to THREE: a toolbar and an inspector for both.
  const one = await onFront({ page, x: 35, y: 75 })
  await page.keyboard.down('Shift')
  await page.mouse.click(one.x, one.y)
  await page.keyboard.up('Shift')
  const pair = page.getByRole('toolbar', { name: '2 items actions' })
  await expect(pair).toBeVisible()

  // ⌘C, ⌘V copies the whole group, and the copy is a group of its own;
  // one undo takes the copy away again.
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(rail.getByRole('button', { name: /^LOGO ?, grouped$/ })).toHaveCount(2)
  await expect(pair).toBeVisible()
  await page.getByRole('button', { name: /^Undo/ }).click()
  await expect(rail.getByRole('button', { name: /^LOGO ?, grouped$/ })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.mouse.click(logo.x, logo.y)
  await expect(pair).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Selected items' })).toContainText('2 items selected')

  // Align left: one step, and THREE moves over to ONE's left edge.
  await pair.getByRole('button', { name: 'Align 2 items' }).click()
  await page.getByRole('dialog', { name: 'Align 2 items' }).getByRole('button', { name: 'Align left edges' }).click()
  await page.keyboard.press('Escape')
  const rows = page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth })
  await rows.getByRole('button', { name: 'THREE', exact: true }).click()
  await expect(positionX(page)).not.toHaveValue('62')
  // Back where it was, for the next steps (it is selected already).
  await positionX(page).fill('62')
  await positionX(page).press('Enter')

  // A drag-box from bare cloth picks all three.
  await chooseTool({ page, tool: 'Graphics' })
  await page.keyboard.press('Escape')
  const from = await onFront({ page, x: 3, y: 97 })
  const to = await onFront({ page, x: 97, y: 20 })
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 4 })
  await page.mouse.up()
  const all = page.getByRole('toolbar', { name: '3 items actions' })
  await expect(all).toBeVisible()

  // A drag on one of them moves them all, as one undo step.
  const undo = page.getByRole('button', { name: /^Undo/ })
  const two = await onFront({ page, x: 50, y: 55 })
  await page.mouse.move(two.x, two.y)
  await page.mouse.down()
  await page.mouse.move(two.x + 20, two.y + 10, { steps: 5 })
  await page.mouse.move(two.x + 40, two.y + 20, { steps: 5 })
  await page.mouse.up()
  await expect(all).toBeVisible()
  await undo.click()
  // Still all three, back where they were: the inspector reads TWO's place.
  await page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth }).getByRole('button', { name: 'TWO', exact: true }).click()
  await expect(positionX(page)).toHaveValue('50')
  await expect(positionY(page)).toHaveValue('55')

  // ⌘A picks every item on the side; Delete removes them all, and one undo brings them back.
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+a')
  await expect(all).toBeVisible()
  await page.keyboard.press('Delete')
  const rail = page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth })
  for (const word of ['ONE', 'TWO', 'THREE']) {
    await expect(rail.getByRole('button', { name: word, exact: true })).toHaveCount(0)
  }
  await undo.click()
  for (const word of ['ONE', 'TWO', 'THREE']) {
    await expect(rail.getByRole('button', { name: word, exact: true })).toBeVisible()
  }
})

test('a group is saved, comes back after a reload, copies whole, and a click picks it whole until it is ungrouped', async ({ page }) => {
  const email = newEmail({ label: 'grouping' })
  emails.push(email)
  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  await chooseTool({ page, tool: 'Text' })
  for (const word of ['LOGO', 'EST']) {
    await page.getByPlaceholder('Your text').fill(word)
    await page.getByPlaceholder('Your text').press('Enter')
  }

  await place({ page, word: 'LOGO', x: 50, y: 70 })
  await place({ page, word: 'EST', x: 50, y: 55 })
  // Shift-click in the layer list adds LOGO to EST.
  const rail = page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth })
  await rail.getByRole('button', { name: 'LOGO', exact: true }).click({ modifiers: ['Shift'] })
  await page.getByRole('toolbar', { name: '2 items actions' }).getByRole('button', { name: 'Group 2 items' }).click()
  await expect(rail.getByRole('button', { name: /^LOGO ?, grouped$/ })).toBeVisible()
  await expectSaved({ page })

  // Saved: after a reload the group is still there.
  await page.reload()
  await expect(rail.getByRole('button', { name: /^EST ?, grouped$/ })).toBeVisible()

  // A click on one word picks the whole group, and a drag moves both.
  const logo = await onFront({ page, x: 50, y: 70 })
  await page.mouse.click(logo.x, logo.y)
  const pair = page.getByRole('toolbar', { name: '2 items actions' })
  await expect(pair).toBeVisible()

  // ⌘C, ⌘V copies the whole group, and the copy is a group of its own;
  // one undo takes the copy away again.
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(rail.getByRole('button', { name: /^LOGO ?, grouped$/ })).toHaveCount(2)
  await expect(pair).toBeVisible()
  await page.getByRole('button', { name: /^Undo/ }).click()
  await expect(rail.getByRole('button', { name: /^LOGO ?, grouped$/ })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.mouse.click(logo.x, logo.y)
  await expect(pair).toBeVisible()

  // Ungroup: a click picks one again.
  await pair.getByRole('button', { name: 'Ungroup 2 items' }).click()
  await expect(rail.getByRole('button', { name: 'LOGO', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.click(logo.x, logo.y)
  // Just LOGO: a click on a single word opens it for typing.
  await expect(pair).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: HOUSE_COPY.type }).and(page.locator(':not([data-type-field])'))).toHaveValue('LOGO')
})
