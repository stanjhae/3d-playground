import { expect, type Locator, type Page, test } from '@playwright/test'

import { HOUSE_COPY } from '../src/lib/house-copy'
import { createTee, openPatternPieces } from './garment-step'
import { chooseTool, deleteAccounts, expectSaved, newEmail, signIn, STUDIO_STAGE as STAGE } from './helpers'

/**
 * Free resize on the 3D garment, and handles on a drawn garment (rough
 * edges, 15 Dec). A 3D corner kept an item's proportions, a free resize was
 * the flat side's alone, and a drawn (pattern) garment showed no handles.
 *
 * - A word's or an image's side handle stretches that side only, as the
 *   flat side's square handle does; Shift on a corner frees width and height.
 * - On a drawn tee, a picked image takes the same handles, and a pocket
 *   picked in the Pattern editor takes corner handles on the drape that
 *   resize it, width and height apart, as one pattern edit and one undo.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** The saved front image's width and height scales. */
async function savedImage({ page }: { page: Page }) {
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const { head } = await response.json()
    type Layer = { kind: string; scale?: number; scaleY?: number }
    const image = (head.content.panels.front.layers as Layer[]).find((layer) => layer.kind === 'image')
    return image ? { w: image.scale!, h: image.scaleY ?? image.scale! } : null
  }, designId)
}

/** The saved pattern's first pocket. */
async function savedPocket({ page }: { page: Page }) {
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const { head } = await response.json()
    return (head.content.pattern?.trims?.pockets?.[0] as { w: number; h: number; x: number; y: number } | undefined) ?? null
  }, designId)
}

async function centre(locator: Locator) {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}

async function drag({ page, from, to }: { page: Page; from: { x: number; y: number }; to: { x: number; y: number } }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 10; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 10, from.y + ((to.y - from.y) * step) / 10)
  }
  await page.mouse.up()
}

test('a side handle on the 3D garment stretches one side of an image, Shift on a corner frees it, and each is one undo', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'resize-3d' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  await chooseTool({ page, tool: 'Graphics' })
  await page.locator('button[draggable="true"]').first().click()
  await expect.poll(() => savedImage({ page }), { timeout: 30_000 }).not.toBeNull()
  const start = (await savedImage({ page }))!

  // The image's right side carries a square handle on the garment, a finger's width.
  const right = page.locator('[data-resize-edge="right"]')
  await expect(right).toBeVisible({ timeout: 30_000 })
  const handle = await centre(right)
  expect(Math.round(handle.box.width)).toBeGreaterThanOrEqual(44)
  const corners = await page.locator('[data-resize-handle]:visible').evaluateAll((each) =>
    each.map((element) => {
      const rect = element.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    }),
  )
  const middle = corners.reduce((sum, at) => ({ x: sum.x + at.x / corners.length, y: sum.y + at.y / corners.length }), { x: 0, y: 0 })

  // Out from the middle, half as far again: wider, no taller.
  await drag({ page, from: handle, to: { x: handle.x + (handle.x - middle.x) * 0.5, y: handle.y + (handle.y - middle.y) * 0.5 } })
  await expect.poll(async () => (await savedImage({ page }))!.w, { timeout: 30_000 }).toBeGreaterThan(start.w * 1.15)
  const stretched = (await savedImage({ page }))!
  expect(stretched.h).toBeCloseTo(start.h, 4)
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(async () => (await savedImage({ page }))!.w, { timeout: 30_000 }).toBeCloseTo(start.w, 4)

  // Shift on a corner: straight out sideways, it widens and leaves the height nearly as it was.
  const corner = await centre(page.locator('[data-resize-handle]:visible').first())
  const across = corner.x < middle.x ? -1 : 1
  await page.keyboard.down('Shift')
  await drag({ page, from: corner, to: { x: corner.x + across * Math.abs(corner.x - middle.x) * 0.6, y: corner.y } })
  await page.keyboard.up('Shift')
  await expect.poll(async () => (await savedImage({ page }))!.w, { timeout: 30_000 }).toBeGreaterThan(start.w * 1.15)
  const free = (await savedImage({ page }))!
  // Proportions no longer held: the height changed by much less than the width.
  expect(free.w / start.w - free.h / start.h).toBeGreaterThan(0.1)
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(async () => (await savedImage({ page }))!.w, { timeout: 30_000 }).toBeCloseTo(start.w, 4)
})

test('a drawn tee: a picked image takes corner and side handles, and the Pattern editor’s pocket resizes from its 3D corner', async ({ page }) => {
  test.skip(process.env.VITE_FLP_TRIMS !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all', 'Trims are off: set VITE_FLP_TRIMS=true or E2E_FLAGS=all')
  test.setTimeout(240_000)
  const email = newEmail({ label: 'resize-3d-pattern' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  // An image first, on the ready-made tee.
  await chooseTool({ page, tool: 'Graphics' })
  await page.locator('button[draggable="true"]').first().click()
  await expect.poll(() => savedImage({ page }), { timeout: 30_000 }).not.toBeNull()

  // Into Pattern mode, a pocket on the front.
  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })
  await openPatternPieces({ page })
  const editor = page.getByTestId('pattern-editor')
  await expect(editor).toBeVisible({ timeout: 30_000 })
  const drape = page.getByTestId('pattern-drape-state')
  await expect(drape).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
  await page.getByTestId('pattern-trims').getByRole('button', { name: 'Add pocket' }).click()
  await expect(editor.locator('[data-trim="pocket1"]')).toBeFocused()
  await expect(drape).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
  await expect.poll(() => savedPocket({ page }), { timeout: 30_000 }).not.toBeNull()
  const before = (await savedPocket({ page }))!

  // Its corners carry handles on the drape; one dragged out from the pocket's middle grows it.
  const handles = page.locator('[data-resize-handle]:visible')
  await expect.poll(() => handles.count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
  const all = await handles.evaluateAll((each) =>
    each.map((element) => {
      const rect = element.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    }),
  )
  const middle = all.reduce((sum, at) => ({ x: sum.x + at.x / all.length, y: sum.y + at.y / all.length }), { x: 0, y: 0 })
  const corner = await centre(handles.first())
  await drag({ page, from: corner, to: { x: corner.x + (corner.x - middle.x) * 0.4, y: corner.y + (corner.y - middle.y) * 0.4 } })
  await expect.poll(async () => (await savedPocket({ page }))!.w, { timeout: 30_000 }).toBeGreaterThan(before.w)
  expect((await savedPocket({ page }))!.h).toBeGreaterThan(before.h)
  // One undo, the pocket as it was.
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(async () => (await savedPocket({ page }))!.w, { timeout: 30_000 }).toBe(before.w)

  // On the design step, the picked image shows its handles on the drawn tee too.
  url.searchParams.set('step', 'design')
  await page.goto(url.toString())
  await expectSaved({ page })
  await expect(page.getByTestId('pattern-drape-state').or(page.locator(STAGE))).toBeVisible({ timeout: 60_000 })
  // Picked from the Layers rail, as a person would. (It was picked through the store's
  // source module, which exists only on the dev server: CI runs the built app, 15 Dec.)
  await chooseTool({ page, tool: 'Graphics' })
  const rail = page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth })
  const row = rail.locator('[data-layer-panel="front"] [data-layer-control="select"]').first()

  if (!(await row.isVisible())) {
    await rail.getByRole('button', { name: /layers/i, expanded: false }).first().click()
  }

  await row.click()
  await expect.poll(() => page.locator('[data-resize-handle]:visible').count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(2)
  // Side handles show only with room for a 44 px target between the corners: with the
  // Graphics library open the stage is narrower, so come in closer on the image first.
  const corners = await page.locator('[data-resize-handle]:visible').evaluateAll((each) =>
    each.map((element) => {
      const rect = element.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    }),
  )
  await page.mouse.move(corners.reduce((sum, at) => sum + at.x, 0) / corners.length, corners.reduce((sum, at) => sum + at.y, 0) / corners.length)
  for (let step = 0; step < 4; step += 1) await page.mouse.wheel(0, -240)
  await expect.poll(() => page.locator('[data-resize-edge]:visible').count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(1)
})
