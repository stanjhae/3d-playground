import { type Page, expect, test } from '@playwright/test'

import { createTee, openPatternPieces } from './garment-step'
import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Pattern mode, Phase D: the 2D pattern and the 3D drape are linked (a piece
 * or seam picked on the sheet lights on the cloth, a tap on the cloth picks
 * its piece on the sheet), and the strain map colours the cloth from the
 * drape itself.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** What the 3D cloth is lighting, as the editor reports it. */
async function lit(page: Page) {
  const probe = page.getByTestId('pattern-3d-link')
  return {
    link: await probe.getAttribute('data-link'),
    pieces: await probe.getAttribute('data-pieces'),
    triangles: Number(await probe.getAttribute('data-triangles')),
  }
}

const canvas = (page: Page) => page.locator('canvas[data-engine]')

test('a piece picked in 2D lights the same island in 3D, and a tap on the cloth picks it back', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'pattern-link' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })

  await openPatternPieces({ page })
  const editor = page.getByTestId('pattern-editor')
  await expect(editor).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expect(page.getByTestId('pattern-3d-link')).toHaveAttribute('data-link', '')
  const plain = await canvas(page).screenshot()

  // The back, picked on the sheet: its island, and only it, lights on the cloth.
  await editor.locator('[data-piece-fill="back"]').click()
  await expect(page.getByTestId('pattern-3d-link')).toHaveAttribute('data-link', 'piece:back')
  expect(await lit(page)).toMatchObject({ pieces: 'back' })
  expect((await lit(page)).triangles).toBeGreaterThan(100)

  // Then the front: the cloth changes with it.
  await editor.locator('[data-piece-fill="front"]').click()
  await expect(page.getByTestId('pattern-3d-link')).toHaveAttribute('data-link', 'piece:front')
  expect(await lit(page)).toMatchObject({ pieces: 'front' })
  await page.mouse.move(0, 0)
  await expect.poll(async () => (await canvas(page).screenshot()).equals(plain)).toBe(false)
  await test.info().attach('front lit', { body: await page.screenshot(), contentType: 'image/png' })

  // A seam lights both its sides.
  await editor.locator('[data-edge="front:1"]').focus()
  await expect(page.getByTestId('pattern-3d-link')).toHaveAttribute('data-link', 'seam:sideL')
  expect(await lit(page)).toMatchObject({ pieces: 'back,front' })
  await test.info().attach('side seam lit', { body: await page.screenshot(), contentType: 'image/png' })

  // A tap on the middle of the cloth (the front, facing the camera) picks the front on the sheet.
  await editor.locator('[data-piece-fill="back"]').click()
  await expect(page.getByTestId('pattern-3d-link')).toHaveAttribute('data-link', 'piece:back')
  const box = (await canvas(page).boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(editor.locator('[data-piece-fill="front"]')).toHaveAttribute('data-focused', 'true')
  await expect(editor.locator('[data-piece-fill="back"]')).toHaveAttribute('data-focused', 'false')
  await expect(page.getByTestId('pattern-3d-link')).toHaveAttribute('data-link', 'piece:front')
  await expect(page.getByTestId('pattern-cutout-tools')).toContainText('Front')
})

test('the strain map colours the drape, on a Global or a Fabric scale', async ({ page }) => {
  test.skip(process.env.VITE_FLP_STRAIN_MAP !== 'true', 'The strain map is off (VITE_FLP_STRAIN_MAP); run with E2E_FLAGS=every')
  test.setTimeout(180_000)
  const email = newEmail({ label: 'pattern-strain' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })

  await openPatternPieces({ page })
  await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  const plain = await canvas(page).screenshot()

  const controls = page.getByTestId('strain-map-controls')
  await controls.getByRole('button', { name: 'Strain map' }).click()
  await expect(controls).toHaveAttribute('data-on', 'true')
  await expect(controls).toContainText('10%+')
  await expect.poll(async () => (await canvas(page).screenshot()).equals(plain)).toBe(false)
  const global = await canvas(page).screenshot()
  await test.info().attach('strain, global', { body: await page.screenshot(), contentType: 'image/png' })

  await controls.getByRole('radio', { name: 'Fabric' }).click()
  await expect(controls).toHaveAttribute('data-scale', 'fabric')
  await expect(controls).toContainText('Fabric limit')
  await expect.poll(async () => (await canvas(page).screenshot()).equals(global)).toBe(false)
  await test.info().attach('strain, fabric', { body: await page.screenshot(), contentType: 'image/png' })

  // Off again: the cloth as it was.
  await controls.getByRole('button', { name: 'Strain map' }).click()
  await expect(controls).toHaveAttribute('data-on', 'false')
})
