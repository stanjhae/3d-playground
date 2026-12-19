import { type Page, expect, test } from '@playwright/test'

import { drawSheet, encodePng, photograph, sketchOnPaper, tiltedView } from '../src/lib/capture/capture-fixtures'
import { SKETCH_EXAMPLES } from '../src/lib/sketch/examples'
import { openPatternPieces, openSketchStudio } from './garment-step'
import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Drawing on paper (VITE_FLP_PAPER_CAPTURE, inside Draw a garment): a
 * photo of a tee drawn on the sketch sheet, taken at an angle, is traced
 * into editable points over the photo, read as a top with sleeves, and
 * drapes like a drawn one. A photo without the sheet's markers asks for
 * the page's corners.
 */

const emails: string[] = []
const SHOTS = process.env.SKETCH_SHOTS
const flagsAll = (process.env.E2E_FLAGS ?? 'all') === 'all'

test.skip(
  !flagsAll && (process.env.VITE_FLP_SKETCH !== 'true' || process.env.VITE_FLP_PAPER_CAPTURE !== 'true'),
  'Drawing on paper is off: set VITE_FLP_SKETCH=true and VITE_FLP_PAPER_CAPTURE=true, or E2E_FLAGS=all',
)

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** The boxy tee drawn in a 0.8 mm pen on the sheet, photographed from a little off square. */
async function teePhoto({ markers = true }: { markers?: boolean } = {}) {
  const tee = SKETCH_EXAMPLES.find((example) => example.id === 'boxy-tee')!.sketch
  const sheet = drawSheet({ outline: sketchOnPaper({ sketch: tee }), penMm: 0.8, pxPerMm: 8, markers })
  const photo = photograph({
    sheet,
    paperToPhoto: tiltedView({
      corners: [
        [150, 80],
        [1030, 150],
        [1090, 1440],
        [70, 1340],
      ],
    }),
    width: 1150,
    height: 1500,
  })
  return Buffer.from(await encodePng(photo))
}

async function openStudio(page: Page) {
  await openSketchStudio({ page })
  const studio = page.getByTestId('sketch-studio')
  await expect(studio).toBeVisible()
  return studio
}

test('a photo of a tee drawn on the sketch sheet traces, reads as a tee and drapes', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'sketch-photo' })
  emails.push(email)
  await signIn({ page, email })
  const studio = await openStudio(page)

  // Methods open one at a time: the upload is under "Draw on paper", below the sheet sizes.
  await studio.getByRole('button', { name: 'Draw on paper' }).click()
  await expect(studio.getByRole('button', { name: 'Sheet (A4)' })).toBeVisible()
  await studio.getByTestId('sketch-photo-input').setInputFiles({ name: 'tee-on-paper.png', mimeType: 'image/png', buffer: await teePhoto() })

  // Traced over the photo: the outline's points to edit, the two handles, and the reading.
  await expect(studio.getByTestId('sketch-underlay')).toBeVisible({ timeout: 30_000 })
  await expect(studio.getByTestId('photo-capture')).toHaveCount(0)
  await expect(studio.getByTestId('capture-handle-top')).toBeVisible()
  await expect(studio.getByTestId('capture-handle-bottom')).toBeVisible()
  const points = await studio.locator('[data-sketch-point]').count()
  expect(points).toBeGreaterThanOrEqual(8)
  expect(points).toBeLessThanOrEqual(60)
  await expect(studio.getByTestId('sketch-family')).toHaveText('A top with sleeves')

  // The hem handle moves from the keyboard: the garment gets longer and stays a tee.
  await studio.getByTestId('capture-handle-bottom').focus()
  await page.keyboard.press('Shift+ArrowDown')
  await expect(studio.getByTestId('sketch-family')).toHaveText('A top with sleeves')

  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/sketch-photo-${page.viewportSize()!.width}.png` })
  }

  await studio.getByRole('button', { name: 'Make it 3D' }).click()
  await expect(page).toHaveURL(/\/create\?.*cloud=/, { timeout: 30_000 })
  await openPatternPieces({ page })
  await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
  await expectSaved({ page })

  const designId = new URL(page.url()).searchParams.get('cloud')!
  const saved = await page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const content = (await response.json()).head?.content
    return { template: content?.template?.id ?? null, pieces: (content?.pattern?.pieces ?? []).map((piece: { id: string }) => piece.id).sort() }
  }, designId)
  expect(saved).toEqual({ template: 'tee-crew-short', pieces: ['back', 'front', 'sleeveL', 'sleeveR'] })
})

test('a photo without the sheet’s markers asks for the page’s corners', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'sketch-corners' })
  emails.push(email)
  await signIn({ page, email })
  const studio = await openStudio(page)

  await studio.getByRole('button', { name: 'Upload a photo' }).click()
  await studio.getByTestId('sketch-photo-input').setInputFiles({ name: 'plain-paper.png', mimeType: 'image/png', buffer: await teePhoto({ markers: false }) })
  const capture = studio.getByTestId('photo-capture')
  await expect(capture.getByTestId('photo-corners')).toBeVisible({ timeout: 30_000 })
  await expect(capture.getByRole('radio', { name: 'A4' })).toHaveAttribute('aria-checked', 'true')
  await expect(capture.locator('[data-photo-corner]')).toHaveCount(4)

  await capture.getByRole('button', { name: 'Cancel' }).click()
  await expect(capture).toHaveCount(0)
  await expect(studio.getByTestId('sketch-underlay')).toHaveCount(0)
})
