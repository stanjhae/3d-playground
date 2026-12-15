import { type Locator, type Page, expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Drawstrings, zips and belt loops (client feedback, 12 Dec) in the
 * studio's Pockets & buttons tool: each added on a garment it suits,
 * resized (by its corner, by Larger, by a field, by count), saved and
 * brought back intact by a reload. As `garment-trims.spec.ts`, the 3D
 * check reads the counts `GarmentTrims` reports from the meshes it built,
 * and the saved document is read back from the API.
 */

test.skip(process.env.VITE_FLP_TRIMS !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all', 'Trims are off: set VITE_FLP_TRIMS=true or E2E_FLAGS=all')

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type SavedFitting = { id: string; kind: string; panel: string; x: number; y: number; w: number; h?: number; count?: number; color?: string; across?: true; teeth?: 'match' }

async function savedFittings({ page }: { page: Page }): Promise<SavedFitting[]> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head?.content?.trims?.fittings ?? []
  }, designId)
}

/** A new design of this garment, open in the Pockets & buttons tool. */
async function openGarment({ page, label, garment, button }: { page: Page; label: string; garment: RegExp; button: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Create' }).click()
  await page.getByRole('radiogroup', { name: 'Garment' }).getByRole('radio', { name: garment }).click({ timeout: 20_000 })
  await page.getByRole('button', { name: button }).click({ timeout: 20_000 })
  await expectSaved({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'design')
  await page.goto(url.toString())
  await chooseTool({ page, tool: 'Pockets & buttons' })
  const panel = page.getByTestId('garment-trims')
  await expect(panel).toBeVisible()
  // The garment measured on the model before anything is placed, so a drawstring finds its waist.
  await expect(page.getByTestId('garment-trims-state')).toHaveText('No trims yet.')
  return panel
}

/** The front's flat side, on screen: its canvas is named for the garment's front ("Front", "Trousers front"). */
async function frontSide({ page }: { page: Page }) {
  const canvas = page.locator('canvas[aria-label^="Design panel "][aria-label*="ront"]').first()

  if (!(await canvas.isVisible())) {
    await page.getByRole('navigation', { name: 'Draw', exact: true }).getByRole('button', { name: /front( side)?$/i }).first().click()
  }

  await expect(canvas).toBeVisible()
  return canvas
}

const trim = (page: Page, id: string) => page.locator(`[data-garment-trim="${id}"]`)

async function boxOf(locator: Locator) {
  return (await locator.boundingBox())!
}

test('a hoodie: a drawstring at its neckline and a front zip, resized, saved and reloaded', async ({ page }) => {
  test.setTimeout(240_000)
  const panel = await openGarment({ page, label: 'fittings-hoodie', garment: /Hoodie/, button: 'Create a hoodie' })
  const state = page.getByTestId('garment-trims-state')
  // A hoodie takes a drawstring and a zip; belt loops need a waist.
  await expect(panel.locator('[data-trim-add="belt-loops"]')).toHaveCount(0)
  await expect(panel.getByTestId('fittings-offered')).toHaveText(/^Belt loops need a waist/)

  // Add drawstring, then a tap low on the front: it goes to the neckline, centred.
  const front = await boxOf(await frontSide({ page }))
  await panel.getByRole('button', { name: 'Add drawstring' }).click()
  await page.mouse.click(front.x + front.width * 0.3, front.y + front.height * 0.8)
  const drawstring = trim(page, 'drawstring-1')
  await expect(drawstring).toHaveAttribute('aria-label', /^Drawstring 1 on Front, metal eyelets 8\.0 cm apart, cords hanging 24\.0 cm/)
  await expect(drawstring).toHaveAttribute('data-trim-kind', 'drawstring')
  await expect(state).toHaveAttribute('data-fittings', '1', { timeout: 30_000 })
  const placed = (await boxOf(drawstring)).y
  expect(placed).toBeLessThan(front.y + front.height * 0.45)

  // Its corner handle dragged out: larger, eyelets wider apart and cords longer, about the top-left corner.
  const handle = drawstring.locator('[data-trim-handle="resize"]')
  const grip = await boxOf(handle)
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2 + 30, grip.y + grip.height / 2 + 30, { steps: 8 })
  await page.mouse.up()
  const tools = page.getByTestId('fitting-fields')
  await expect.poll(async () => Number(await tools.locator('input[name="fitting-width"]').inputValue())).toBeGreaterThan(80)
  const gap = Number(await tools.locator('input[name="fitting-width"]').inputValue())
  const cord = Number(await tools.locator('input[name="fitting-height"]').inputValue())
  expect(cord).toBeGreaterThan(240)

  // A black cord.
  await tools.getByRole('button', { name: 'Cord colour #1d1b19' }).click()

  // A zip from the keyboard: down the front's centre line, focused; Larger makes it a tenth longer.
  await panel.getByRole('button', { name: 'Add zip' }).focus()
  await page.keyboard.press('Enter')
  const zip = trim(page, 'zip-1')
  await expect(zip).toBeFocused()
  await expect(zip).toHaveAttribute('aria-label', /^Zip 1 on Front, 42\.0 cm long, running down, metal teeth/)
  await expect(state).toHaveAttribute('data-fittings', '2', { timeout: 30_000 })
  await page.getByTestId('fitting-fields').getByRole('button', { name: 'Larger' }).click()
  await expect(zip).toHaveAttribute('aria-label', /46\.2 cm long/)
  await page.getByTestId('fitting-fields').getByRole('button', { name: 'Teeth match the tape' }).click()
  await expect(zip).toHaveAttribute('aria-label', /teeth in the tape’s colour/)

  // Saved with both, and they come back from a reload as they were.
  await expectSaved({ page })
  const saved = await savedFittings({ page })
  expect(saved.map((entry) => entry.kind)).toEqual(['drawstring', 'zip'])
  expect(saved[0]).toMatchObject({ w: gap, h: cord, color: '#1d1b19' })
  expect(saved[1]).toMatchObject({ w: 462, teeth: 'match' })
  expect(saved[1]!.across).toBeUndefined()

  await page.reload()
  await chooseTool({ page, tool: 'Pockets & buttons' })
  await frontSide({ page })
  await expect(trim(page, 'drawstring-1')).toHaveAttribute('aria-label', new RegExp(`eyelets ${(gap / 10).toFixed(1)} cm apart, cords hanging ${(cord / 10).toFixed(1)} cm`))
  await expect(trim(page, 'zip-1')).toHaveAttribute('aria-label', /46\.2 cm long, running down, teeth in the tape’s colour/)
  await expect(page.getByTestId('garment-trims-state')).toHaveAttribute('data-fittings', '2', { timeout: 30_000 })
  await expect(page.getByTestId('trims-off-cloth')).toHaveCount(0)
  expect(await savedFittings({ page })).toEqual(saved)
})

test('trousers: belt loops round the waist, more of them and larger, saved and reloaded', async ({ page }) => {
  test.setTimeout(240_000)
  const panel = await openGarment({ page, label: 'fittings-trousers', garment: /Trousers/, button: 'Create a pair of trousers' })
  const state = page.getByTestId('garment-trims-state')
  // Pocket, button, drawstring, zip and belt loops, and since 15 Dec a patch, a rivet and a snap.
  await expect(panel.locator('[data-trim-add]')).toHaveCount(8)
  await expect(panel.locator('[data-trim-add="patch"], [data-trim-add="rivet"], [data-trim-add="snap"]')).toHaveCount(3)

  // Tapped onto the front anywhere: a set at the waist.
  const front = await boxOf(await frontSide({ page }))
  await panel.getByRole('button', { name: 'Add belt loops' }).click()
  await page.mouse.click(front.x + front.width * 0.5, front.y + front.height * 0.5)
  const loops = trim(page, 'belt-loops-1')
  await expect(loops).toHaveAttribute('aria-label', /^Belt loops 1 on Trousers front, 4 loops across 30\.0 cm, 5\.0 cm high/)
  await expect(state).toHaveAttribute('data-fittings', '1', { timeout: 30_000 })
  expect((await boxOf(loops)).y).toBeLessThan(front.y + front.height * 0.15)

  // Five loops, a tenth larger, in navy.
  const tools = page.getByTestId('fitting-fields')
  await tools.getByRole('button', { name: 'More loops' }).click()
  await expect(tools.getByTestId('loop-count')).toHaveText('5')
  await tools.getByRole('button', { name: 'Larger' }).click()
  await expect(loops).toHaveAttribute('aria-label', /5 loops across 33\.0 cm, 5\.5 cm high/)
  await tools.getByRole('button', { name: 'Loop colour #1f2a44' }).click()
  await expect(loops).not.toHaveAttribute('aria-label', /garment’s cloth/)

  // Dragged sideways on the flat side: it follows and lands as one step.
  const before = await boxOf(loops)
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2 + 25, before.y + before.height / 2 + 30, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await boxOf(loops)).y).toBeGreaterThan(before.y + 20)

  await expectSaved({ page })
  const saved = await savedFittings({ page })
  expect(saved).toEqual([expect.objectContaining({ kind: 'belt-loops', count: 5, w: 330, h: 55, color: '#1f2a44' })])

  await page.reload()
  await chooseTool({ page, tool: 'Pockets & buttons' })
  await frontSide({ page })
  await expect(trim(page, 'belt-loops-1')).toHaveAttribute('aria-label', /5 loops across 33\.0 cm, 5\.5 cm high/)
  await expect(page.getByTestId('garment-trims-state')).toHaveAttribute('data-fittings', '1', { timeout: 30_000 })
  expect(await savedFittings({ page })).toEqual(saved)
})
