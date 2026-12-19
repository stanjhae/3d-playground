import { type Locator, type Page, expect, test } from '@playwright/test'

import { openSketchStudio } from './garment-step'
import { deleteAccounts, newEmail, signIn } from './helpers'

/**
 * Draw a garment says where and how (client feedback, 11 Dec, clips 9 and
 * 10): pulling the tee's hem in too far is refused with a message that
 * names the hem and the fix, the hem itself highlighted and labelled, and
 * the width to reach drawn as a dashed line. The reading follows each edit:
 * Undo brings the tee back. A loop in the outline is reported with
 * "Remove the loop", which removes it.
 */

const emails: string[] = []
const SHOTS = process.env.SKETCH_SHOTS

test.skip(
  process.env.VITE_FLP_SKETCH !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all',
  'Draw a garment is off: set VITE_FLP_SKETCH=true or E2E_FLAGS=all',
)

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function openWithTee(page: Page) {
  const email = newEmail({ label: 'sketch-refusal' })
  emails.push(email)
  await signIn({ page, email })
  await openSketchStudio({ page })
  const studio = page.getByTestId('sketch-studio')
  await expect(studio).toBeVisible()
  await studio.getByRole('button', { name: 'Boxy tee' }).click()
  await expect(studio.getByTestId('sketch-family')).toHaveText('A top with sleeves')
  return studio
}

/** Moves a point with the keyboard: Shift and an arrow is 2 cm. */
async function nudge(studio: Locator, index: number, key: string, times: number) {
  await studio.locator(`[data-sketch-point="${index}"]`).focus()

  for (let i = 0; i < times; i += 1) {
    await studio.page().keyboard.press(`Shift+${key}`)
  }
}

function centre(box: { x: number; y: number; width: number; height: number }) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test('a hem pulled in too far: the message names the hem and the fix, the hem is marked with the width to reach', async ({ page }) => {
  test.setTimeout(120_000)
  const studio = await openWithTee(page)
  // The hem's outer corner, 25 cm right of centre, in to 5 cm.
  await nudge(studio, 8, 'ArrowLeft', 10)

  const refusal = studio.getByTestId('sketch-refusal')
  await expect(refusal).toContainText('Hem:')
  await expect(refusal).toContainText('The hem is too narrow to wear (marked)')
  await expect(refusal).toContainText('Drag its outer corner out to the dashed line')

  const problem = studio.getByTestId('sketch-problem')
  await expect(problem).toHaveAttribute('data-label', 'Hem')
  await expect(problem.getByTestId('sketch-problem-label')).toHaveText('Hem')
  await expect(problem.getByTestId('sketch-problem-span')).toBeAttached()
  await expect(problem.getByTestId('sketch-problem-ghost')).toBeVisible()

  // The marker is on the hem, between the centre line and the corner, at the corner's height: not up the side seam.
  const corner = centre((await studio.locator('[data-sketch-point="8"] rect, [data-sketch-point="8"] circle:not([fill="transparent"])').first().boundingBox())!)
  const middle = centre((await studio.locator('[data-sketch-point="9"] rect, [data-sketch-point="9"] circle:not([fill="transparent"])').first().boundingBox())!)
  const span = (await problem.getByTestId('sketch-problem-span').boundingBox())!
  expect(Math.abs(centre(span).y - corner.y)).toBeLessThan(8)
  expect(span.x).toBeGreaterThanOrEqual(middle.x - 15)
  expect(span.x + span.width).toBeLessThanOrEqual(corner.x + 15)
  // The dashed line reaches past the drawn corner, out to the body's width.
  const ghost = (await problem.getByTestId('sketch-problem-ghost').boundingBox())!
  expect(ghost.x + ghost.width).toBeGreaterThan(corner.x + 20)

  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/sketch-refusal-${page.viewportSize()!.width}.png` })
  }

  // Each edit is read afresh: Undo puts the corner back, and the tee reads again.
  await studio.getByRole('button', { name: 'Undo' }).click()
  await expect(studio.getByTestId('sketch-family')).toHaveText('A top with sleeves')
  await expect(studio.getByTestId('sketch-problem')).toHaveCount(0)
})

test('a loop in the outline is reported where it is, and Remove the loop removes it', async ({ page }) => {
  test.setTimeout(120_000)
  const studio = await openWithTee(page)
  // The cuff's outer corner pulled down and in, across the body: the outline crosses itself.
  await nudge(studio, 4, 'ArrowLeft', 15)
  await nudge(studio, 4, 'ArrowDown', 15)

  const refusal = studio.getByTestId('sketch-refusal')
  await expect(refusal).toContainText('crosses over itself')
  await expect(studio.getByTestId('sketch-problem-crossing').first()).toBeVisible()
  const loops = studio.getByTestId('sketch-loops').getByRole('button', { name: /Remove the loop/ })
  await expect(loops.first()).toBeVisible()
  // One button per crossing, each numbered on the drawing.
  const before = await studio.getByTestId('sketch-problem-crossing').count()
  await expect(loops).toHaveCount(before)

  await loops.first().click()
  await expect.poll(() => studio.getByTestId('sketch-problem-crossing').count()).toBeLessThan(before)
  // One undo step: Undo brings the loop back.
  await studio.getByRole('button', { name: 'Undo' }).click()
  await expect(studio.getByTestId('sketch-problem-crossing')).toHaveCount(before)
})
