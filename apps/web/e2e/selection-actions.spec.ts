import { type Page, expect, test } from '@playwright/test'

import { HOUSE_COPY } from '../src/lib/house-copy'
import { createTee } from './garment-step'
import { chooseTool, deleteAccounts, expectSaved, newEmail, panelCanvas, signIn } from './helpers'

/**
 * Remove and Duplicate in one fixed place (collaborator, 5 Dec): the bar
 * sits in the stage's corner whatever the tool, and the pointer over a
 * picked mark says what a press would do, as in Word.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const bar = (page: Page) => page.getByTestId('selection-actions')

async function frontPoint({ page, x, y }: { page: Page; x: number; y: number }) {
  const box = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  return { x: box.x + (box.width * x) / 100, y: box.y + (box.height * (100 - y)) / 100 }
}

test('Remove and Duplicate stay in one corner in every tool, and the pointer shows what a press does', async ({ page }) => {
  const email = newEmail({ label: 'selection-actions' })
  emails.push(email)
  // The collaborator's laptop.
  await page.setViewportSize({ width: 1366, height: 768 })
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  // Nothing picked: the bar is there, greyed, so its corner never jumps.
  await expect(bar(page)).toBeVisible()
  await expect(bar(page).getByRole('button', { name: HOUSE_COPY.removeItem })).toBeDisabled()
  const empty = (await bar(page).boundingBox())!

  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill('HI')
  await page.getByPlaceholder('Your text').press('Enter')
  await expectSaved({ page })
  await expect(bar(page).getByRole('button', { name: HOUSE_COPY.removeItem })).toBeEnabled()

  // One bar in every tool: beside the picked word while its frame shows on the
  // garment (client review, 19 Dec), else in the stage's corner, where it never jumps.
  const riding = page.getByTestId('riding-selection-actions').getByTestId('selection-actions')

  for (const tool of ['Text', 'Draw', 'Graphics', 'Upload'] as const) {
    await chooseTool({ page, tool })
    await expect(bar(page)).toHaveCount(1)

    if (await riding.isVisible()) {
      continue
    }

    const box = (await bar(page).boundingBox())!
    expect({ x: Math.round(box.x + box.width), y: Math.round(box.y) }).toEqual({ x: Math.round(empty.x + empty.width), y: Math.round(empty.y) })
  }

  // Duplicate, then Remove the copy: one item left on the cloth.
  // A tool change can drop what was picked: pick the word again from Layers.
  const rows = page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth })
  await rows.getByRole('button', { name: 'HI', exact: true }).click()
  await bar(page).getByRole('button', { name: HOUSE_COPY.duplicateItem }).click()
  await expect(rows.getByRole('button', { name: 'HI', exact: true })).toHaveCount(2)
  await bar(page).getByRole('button', { name: HOUSE_COPY.removeItem }).click()
  await expect(rows.getByRole('button', { name: 'HI', exact: true })).toHaveCount(1)

  // Lock greys out Remove; Unlock brings it back.
  await rows.getByRole('button', { name: 'HI', exact: true }).click()
  await bar(page).getByRole('button', { name: 'Lock' }).click()
  await expect(bar(page).getByRole('button', { name: HOUSE_COPY.removeItem })).toBeDisabled()
  await bar(page).getByRole('button', { name: 'Unlock' }).click()
  await expect(bar(page).getByRole('button', { name: HOUSE_COPY.removeItem })).toBeEnabled()

  // Over the picked word the pointer is a move; off it, the canvas's own.
  await chooseTool({ page, tool: 'Text' })
  const canvas = panelCanvas({ page, panel: 'Front' })
  // Still picked from the Lock step: put it in the middle of the front.
  for (const [name, value] of [['Position X, percent of panel', '50'], ['Position Y, percent of panel', '50']] as const) {
    await page.getByRole('textbox', { name }).fill(value)
    await page.getByRole('textbox', { name }).press('Enter')
  }
  const word = { x: 50, y: 50 }
  const over = await frontPoint({ page, ...word })
  await page.mouse.move(over.x, over.y)
  await expect(canvas).toHaveCSS('cursor', 'move')

  // The corner says it resizes; a drag on it reads the size beside the pointer.
  const corner = await canvas.evaluate((node) => {
    const rect = node.getBoundingClientRect()

    for (let fy = 0.2; fy <= 0.9; fy += 0.01) {
      for (let fx = 0.1; fx <= 0.95; fx += 0.01) {
        const at = { clientX: rect.left + rect.width * fx, clientY: rect.top + rect.height * fy }
        node.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', buttons: 0, ...at }))

        if (getComputedStyle(node).cursor === 'nwse-resize') {
          return { x: at.clientX, y: at.clientY }
        }
      }
    }

    return null
  })
  expect(corner).not.toBeNull()
  await page.mouse.move(corner!.x, corner!.y)
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize')
  await page.mouse.down()
  await page.mouse.move(corner!.x + 30, corner!.y + 20, { steps: 5 })
  await expect(page.getByTestId('drag-readout')).toHaveText(/^W \d+\.\d% · H \d+\.\d%$/)
  await page.mouse.up()
  await expect(page.getByTestId('drag-readout')).toHaveCount(0)

  const off = await frontPoint({ page, x: 5, y: 5 })
  await page.mouse.move(off.x, off.y)
  await expect(canvas).toHaveCSS('cursor', 'crosshair')
})
