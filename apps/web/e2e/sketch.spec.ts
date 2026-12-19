import { type Page, expect, test } from '@playwright/test'

import { openPatternPieces, openSketchStudio } from './garment-step'
import { chooseTool, deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Draw a garment (beta, VITE_FLP_SKETCH): pick a starter sketch, Make it
 * 3D, see it drape and save as a pattern, reload, then go back to the
 * sketch, change it, and see it drape again.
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

type SavedPiece = { id: string; outline: Array<{ id: string; x: number; y: number }> }

async function savedContent({ page }: { page: Page }) {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const content = (await response.json()).head?.content
    return { template: content?.template ?? null, pattern: content?.pattern ?? null }
  }, designId) as Promise<{ template: { id: string; version: number } | null; pattern: { pieces: SavedPiece[] } | null }>
}

const drapeState = (page: Page) => page.getByTestId('pattern-drape-state')

test('draw a boxy tee from the example, make it 3D, save, reload, then redraw it and drape again', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'sketch' })
  emails.push(email)
  await signIn({ page, email })

  // From a blank tee's Edit sketch step: its own pieces are drawn back as the starting sketch.
  await openSketchStudio({ page })
  const studio = page.getByTestId('sketch-studio')
  await expect(studio).toBeVisible()

  await studio.getByRole('button', { name: 'Boxy tee' }).click()
  await expect(studio.getByTestId('sketch-family')).toHaveText('A top with sleeves')
  await expect(studio.getByTestId('sketch-warnings')).toHaveCount(0)

  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/sketch-studio-${page.viewportSize()!.width}.png` })
  }

  // On a phone the drawing sits above the panel, and everything in the panel can be reached.
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(studio.getByTestId('sketch-surface')).toBeInViewport()
  await studio.getByRole('button', { name: 'Make it 3D' }).scrollIntoViewIfNeeded()
  await expect(studio.getByRole('button', { name: 'Make it 3D' })).toBeInViewport()

  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/sketch-studio-375.png` })
  }

  await page.setViewportSize({ width: 1366, height: 768 })
  await studio.getByRole('button', { name: 'Make it 3D' }).click()
  await expect(page).toHaveURL(/\/create\?.*cloud=/, { timeout: 30_000 })
  await openPatternPieces({ page })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
  await expectSaved({ page })

  const first = await savedContent({ page })
  expect(first.template?.id).toBe('tee-crew-short')
  expect(first.pattern!.pieces.map((piece) => piece.id).sort()).toEqual(['back', 'front', 'sleeveL', 'sleeveR'])

  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/sketch-draped-${page.viewportSize()!.width}.png` })
  }

  // Reload: the saved pattern drapes again, and the sketch is still there to edit.
  await page.reload()
  await openPatternPieces({ page })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
  await chooseTool({ page, tool: 'Edit sketch' })
  const entry = page.getByTestId('sketch-entry')
  await entry.getByRole('button', { name: 'Edit the sketch' }).click()
  const again = page.getByTestId('sketch-studio')
  await expect(again.getByTestId('sketch-family')).toHaveText('A top with sleeves')

  // Lengthen it: the last point (the hem's corner) goes down 4 cm from the keyboard.
  const points = again.locator('[data-sketch-point]')
  const hemCorner = points.nth((await points.count()) - 2)
  await hemCorner.focus()
  await page.keyboard.press('Shift+ArrowDown')
  await page.keyboard.press('Shift+ArrowDown')
  await again.getByRole('button', { name: 'Make it 3D' }).click()
  await expect(again).toHaveCount(0)
  await openPatternPieces({ page })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
  await expectSaved({ page })

  const second = await savedContent({ page })
  // Pieces are cut with the hem at y = 0, so a longer hem is a taller front.
  const length = (content: typeof first) => {
    const ys = content.pattern!.pieces.find((piece) => piece.id === 'front')!.outline.map((point) => point.y)
    return Math.max(...ys) - Math.min(...ys)
  }
  expect(length(second)).toBeGreaterThan(length(first) + 30)
})
