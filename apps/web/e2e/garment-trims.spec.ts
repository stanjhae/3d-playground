import { type Locator, type Page, expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectSaved, focusSide, newEmail, panelCanvas, signIn } from './helpers'

/**
 * Trims anywhere (the studio's Trims tool): pockets and buttons added,
 * moved, removed and brought back with undo on a catalogue tee, by mouse
 * and by keyboard, outside Pattern mode. WebGL pixels aren't stable enough
 * to compare, so the 3D check reads the counts `GarmentTrims` reports from
 * the meshes it built (`garment-trims-state`); the saved document is read
 * back from the API.
 */

test.skip(process.env.VITE_FLP_TRIMS !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all', 'Trims are off: set VITE_FLP_TRIMS=true or E2E_FLAGS=all')

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type SavedTrims = {
  pockets?: Array<{ id: string; panel: string; x: number; y: number; w: number; h: number; sewn: string[] }>
  buttons?: Array<{ id: string; panel: string; x: number; y: number; size: number; color: string }>
}

async function savedTrims({ page }: { page: Page }): Promise<SavedTrims | null> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head?.content?.trims ?? null
  }, designId)
}

async function openTrims({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Pockets & buttons' })
  const panel = page.getByTestId('garment-trims')
  await expect(panel).toBeVisible()
  await expect(page.getByTestId('garment-trims-state')).toHaveText('No trims yet.')
  await focusSide({ page, panel: 'Front' })
  return panel
}

const trim = (page: Page, id: string) => page.locator(`[data-garment-trim="${id}"]`)

async function centreOf(locator: Locator) {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('by mouse: place, drag, remove and undo a pocket and a button on the tee', async ({ page }) => {
  test.setTimeout(180_000)
  const panel = await openTrims({ page, label: 'trims-mouse' })
  const state = page.getByTestId('garment-trims-state')
  const front = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!

  // A pocket, clicked onto the front: drawn with its dashed stitch line, picked, and sewn on in 3D.
  await panel.getByRole('button', { name: 'Add pocket' }).click()
  await expect(panel.getByRole('button', { name: 'Click where it goes…' })).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.click(front.x + front.width * 0.65, front.y + front.height * 0.3)
  const pocket = trim(page, 'pocket-1')
  await expect(pocket).toHaveAttribute('aria-label', /^Pocket 1 on Front, 12\.0 by 14\.0 cm, sewn on the right side, bottom and left side/)
  await expect(pocket).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-garment-trim-stitch="pocket-1"]').first()).toHaveAttribute('stroke-dasharray', '3 2.5')
  await expect(state).toHaveAttribute('data-pockets', '1', { timeout: 30_000 })
  expect(Number(await state.getAttribute('data-stitches'))).toBeGreaterThan(20)

  // Dragged down and left: it follows the pointer and lands as one step.
  const before = await centreOf(pocket)
  await page.mouse.move(before.x, before.y)
  await page.mouse.down()
  await page.mouse.move(before.x - 40, before.y + 60, { steps: 8 })
  await page.mouse.up()
  const after = await centreOf(pocket)
  expect(after.x).toBeLessThan(before.x - 30)
  expect(after.y).toBeGreaterThan(before.y + 50)

  // A button, clicked onto the front.
  await panel.getByRole('button', { name: 'Add button' }).click()
  await page.mouse.click(front.x + front.width * 0.5, front.y + front.height * 0.6)
  const button = trim(page, 'button-1')
  await expect(button).toHaveAttribute('aria-label', /^Button 1 on Front, 2\.0 cm across/)
  await expect(state).toHaveAttribute('data-buttons', '1', { timeout: 30_000 })
  await expect(page.getByTestId('trim-layers').getByRole('button', { name: /^Button 1 on Front/ })).toBeVisible()

  await expectSaved({ page })
  const saved = await savedTrims({ page })
  expect(saved?.pockets).toHaveLength(1)
  expect(saved?.buttons).toHaveLength(1)

  // Removed from the selection bar, and brought back with Undo.
  const actions = page.getByRole('toolbar', { name: 'Trim actions' })
  await actions.getByRole('button', { name: 'Remove Button 1' }).click()
  await expect(button).toHaveCount(0)
  await expect(state).toHaveAttribute('data-buttons', '0', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(button).toHaveCount(1)
  await expect(state).toHaveAttribute('data-buttons', '1', { timeout: 30_000 })

  // The pocket too, then back; the move before it is kept.
  await pocket.click()
  await actions.getByRole('button', { name: 'Remove Pocket 1' }).click()
  await expect(pocket).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(pocket).toHaveCount(1)
  const back = await centreOf(pocket)
  expect(Math.abs(back.x - after.x)).toBeLessThan(2)

  // Undo once more takes back the button, then the drag.
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(button).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => (await centreOf(pocket)).x).toBeGreaterThan(before.x - 2)
})

test('by keyboard: add, nudge, resize, remove and undo a pocket and a button on the tee', async ({ page }) => {
  test.setTimeout(180_000)
  const panel = await openTrims({ page, label: 'trims-keys' })
  const state = page.getByTestId('garment-trims-state')
  const undo = process.platform === 'darwin' ? 'Meta+Z' : 'Control+Z'

  // Enter on Add pocket puts one on the front's chest and focuses it.
  await panel.getByRole('button', { name: 'Add pocket' }).focus()
  await page.keyboard.press('Enter')
  const pocket = trim(page, 'pocket-1')
  await expect(pocket).toBeFocused()
  await expect(state).toHaveAttribute('data-pockets', '1', { timeout: 30_000 })

  // Shift+ArrowUp: 10 mm up. Plus: 5 mm larger each way.
  const start = await centreOf(pocket)
  await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(async () => (await centreOf(pocket)).y).toBeLessThan(start.y - 2)
  await page.keyboard.press('+')
  await expect(pocket).toHaveAttribute('aria-label', /^Pocket 1 on Front, 12\.5 by 14\.5 cm/)
  await expect(page.getByTestId('garment-trim-tools').locator('input[name="pocket-width"]')).toHaveValue('125')

  // Delete removes it; undo brings it back.
  await page.keyboard.press('Delete')
  await expect(pocket).toHaveCount(0)
  await expect(state).toHaveAttribute('data-pockets', '0', { timeout: 30_000 })
  await page.keyboard.press(undo)
  await expect(pocket).toHaveCount(1)
  await expect(pocket).toHaveAttribute('aria-label', /12\.5 by 14\.5 cm/)

  // A button the same way: Enter, then nudge, size up, Backspace, undo.
  await panel.getByRole('button', { name: 'Add button' }).focus()
  await page.keyboard.press('Enter')
  const button = trim(page, 'button-1')
  await expect(button).toBeFocused()
  await expect(state).toHaveAttribute('data-buttons', '1', { timeout: 30_000 })
  const buttonStart = await centreOf(button)
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(async () => (await centreOf(button)).x).toBeGreaterThan(buttonStart.x + 2)
  await page.keyboard.press('+')
  await expect(button).toHaveAttribute('aria-label', /^Button 1 on Front, 2\.1 cm across/)
  await page.keyboard.press('Backspace')
  await expect(button).toHaveCount(0)
  await page.keyboard.press(undo)
  await expect(button).toHaveCount(1)

  // Saved with both, and they come back after a reload.
  await expectSaved({ page })
  await page.reload()
  await chooseTool({ page, tool: 'Pockets & buttons' })
  await expect(trim(page, 'pocket-1')).toHaveCount(1)
  await expect(trim(page, 'button-1')).toHaveCount(1)
  await expect(page.getByTestId('garment-trims-state')).toHaveAttribute('data-pockets', '1', { timeout: 30_000 })
  const saved = await savedTrims({ page })
  expect(saved?.pockets?.[0]?.w).toBe(125)
  expect(saved?.buttons?.[0]?.size).toBe(21)
})
