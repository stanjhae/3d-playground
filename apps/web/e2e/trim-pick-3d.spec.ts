import { expect, type Page, test } from '@playwright/test'

import { chooseTool, clothPoint, deleteAccounts, expectSaved, fingers, newEmail, signIn, stageStill, STUDIO_STAGE } from './helpers'

/**
 * Picking a pocket, button or zip by a tap on the 3D garment (beta check,
 * 13 Dec: they could be picked only on the flat side, though the hint
 * says "Pick a pocket, button or zip on the garment"). A tap picks it, so
 * its corner handles and the panel's controls show; a tap on bare cloth
 * lets go; a drag that starts on one turns the garment and neither picks
 * nor moves it. By finger on a 392 px phone (`chromium-touch`) and by
 * mouse at laptop width (`chromium`).
 */

test.skip(process.env.VITE_FLP_TRIMS !== 'true', 'Trims are off')

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type Saved = { id: string; panel: string; x: number; y: number }

async function savedTrims({ page }: { page: Page }): Promise<Saved[]> {
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const trims = (await response.json()).head?.content?.trims ?? {}
    return [...(trims.pockets ?? []), ...(trims.buttons ?? []), ...(trims.fittings ?? [])]
  }, designId)
}

const settings = (page: Page) => page.getByTestId('garment-trim-tools')
const handles = (page: Page) => page.locator('[data-resize-handle]:visible')
const said = (page: Page) => page.locator('p.sr-only[role="status"]')

/** Where a trim's middle is on the 3D garment, on screen. */
async function onScreen({ page, trim }: { page: Page; trim: Saved }) {
  const at = await clothPoint({ page, panel: trim.panel, x: trim.x, y: trim.y })
  expect(at, `${trim.id} is in view`).not.toBeNull()
  return { x: at!.x, y: at!.y }
}

/** A spot on the front's bare cloth as far as can be from these points and from any corner handle. */
async function bareCloth({ page, avoid }: { page: Page; avoid: { x: number; y: number }[] }) {
  const corners = await handles(page).evaluateAll((each) =>
    each.map((element) => {
      const rect = element.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    }),
  )
  const away = [...avoid, ...corners]
  let best: { x: number; y: number; clear: number } | null = null

  // The upper chest's far side too: the button goes down and the pocket sits low, so it stays
  // 55 px or more clear. Without it the best spot was 37-40 px off, as the 3D framing
  // settled a few pixels either way (CI, 14 Dec).
  for (const [x, y] of [[0.2, 0.25], [0.8, 0.25], [0.5, 0.15], [0.2, 0.5], [0.8, 0.5], [0.5, 0.35], [0.2, 0.75], [0.3, 0.85]] as const) {
    const at = await clothPoint({ page, panel: 'front', x, y })

    if (!at) continue
    const clear = Math.min(...away.map((point) => Math.hypot(point.x - at.x, point.y - at.y)))
    if (!best || clear > best.clear) best = { x: at.x, y: at.y, clear }
  }

  expect(best!.clear, 'a bare spot clear of the trims').toBeGreaterThan(40)
  return { x: best!.x, y: best!.y }
}

/** Adds a trim by Enter on its Add button (it goes on the chest, picked), and returns it as saved. */
async function addByKey({ page, name }: { page: Page; name: string }) {
  const before = new Set((await savedTrims({ page })).map((each) => each.id))
  await page.getByTestId('garment-trims').getByRole('button', { name }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await savedTrims({ page })).length, { timeout: 30_000 }).toBe(before.size + 1)
  return (await savedTrims({ page })).find((each) => !before.has(each.id))!
}

test('a finger tap on a pocket or button on the 3D garment picks it; bare cloth lets go; a drag turns the garment', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-touch', 'The phone')
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 392, height: 850 })
  const email = newEmail({ label: 'touch-trim-pick' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).tap()
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await chooseTool({ page, tool: 'Pockets & buttons' })

  // A button, taken down off the chest on the flat side, then a pocket on the chest.
  const flat = page.getByRole('radio', { name: 'Flat view' })

  if (await flat.isVisible()) {
    await flat.tap()
  }

  const placed = await addByKey({ page, name: 'Add button' })
  await expect(page.locator(`[data-garment-trim="${placed.id}"]`)).toBeFocused()

  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press('Shift+ArrowDown')
  }

  await expect.poll(async () => (await savedTrims({ page })).find((each) => each.id === placed.id)!.y, { timeout: 30_000 }).toBeLessThan(placed.y - 0.1)
  const pocket = await addByKey({ page, name: 'Add pocket' })
  const button = (await savedTrims({ page })).find((each) => each.id === placed.id)!
  await page.keyboard.press('Escape')
  await expect(settings(page)).toHaveCount(0)

  // The 3D garment, from the front.
  const garment = page.getByRole('radio', { name: '3D view' })

  if (await garment.isVisible()) {
    await garment.tap()
  }

  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front' }).tap()
  await stageStill({ page })
  await expect(handles(page)).toHaveCount(0)
  const touch = await fingers({ page })

  // A finger a little off the button's middle still picks it: a small trim is a finger's width.
  const buttonAt = await onScreen({ page, trim: button })
  await touch.tap({ x: buttonAt.x + 12, y: buttonAt.y - 6 })
  await expect(settings(page)).toHaveAttribute('aria-label', 'Button 1 settings')
  await expect(said(page)).toHaveText('Button 1 selected.')
  await expect.poll(() => handles(page).count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(1)

  // Bare cloth on the front, clear of both trims and of the button's handles: let go.
  const pocketAt = await onScreen({ page, trim: pocket })
  const bare = await bareCloth({ page, avoid: [buttonAt, pocketAt] })
  await touch.tap(bare)
  await expect(settings(page)).toHaveCount(0)
  await expect(handles(page)).toHaveCount(0)

  // The pocket.
  await touch.tap(pocketAt)
  await expect(settings(page)).toHaveAttribute('aria-label', 'Pocket 1 settings')
  await expect(said(page)).toHaveText('Pocket 1 selected.')
  await expect.poll(() => handles(page).count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(1)
  await page.getByRole('button', { name: 'Deselect' }).first().tap()
  await expect(settings(page)).toHaveCount(0)

  // A drag that starts on the pocket turns the garment: nothing picked, nothing moved.
  const middleBefore = (await clothPoint({ page, panel: 'front', x: 0.5, y: 0.5 }))!
  await touch.swipe([{ from: pocketAt, to: { x: pocketAt.x + 90, y: pocketAt.y } }], 12)
  await stageStill({ page })
  await expect(settings(page)).toHaveCount(0)
  await expect(handles(page)).toHaveCount(0)
  const middleAfter = await clothPoint({ page, panel: 'front', x: 0.5, y: 0.5 })
  expect(middleAfter === null || Math.abs(middleAfter.x - middleBefore.x) > 8, 'the garment turned').toBe(true)
  const after = (await savedTrims({ page })).find((each) => each.id === pocket.id)!
  expect({ x: after.x, y: after.y }).toEqual({ x: pocket.x, y: pocket.y })
})

test('a click on a zip on the 3D garment picks it and shows its handles; a drag from it turns the garment', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'Laptop width, by mouse')
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1366, height: 768 })
  const email = newEmail({ label: 'trim-pick-3d' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await chooseTool({ page, tool: 'Pockets & buttons' })
  const zip = await addByKey({ page, name: 'Add zip' })
  await page.getByRole('button', { name: 'Deselect' }).first().click()
  await expect(settings(page)).toHaveCount(0)
  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front' }).click()
  await stageStill({ page })
  await expect(handles(page)).toHaveCount(0)

  const at = await onScreen({ page, trim: zip })
  await page.mouse.click(at.x, at.y)
  await expect(settings(page)).toHaveAttribute('aria-label', 'Zip 1 settings')
  await expect(said(page)).toHaveText('Zip 1 selected.')
  await expect.poll(() => handles(page).count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(1)

  // Off the garment: let go.
  const stage = (await page.locator(STUDIO_STAGE).boundingBox())!
  await page.mouse.click(stage.x + 12, stage.y + stage.height - 12)
  await expect(settings(page)).toHaveCount(0)

  // A drag from the zip turns the garment and leaves it unpicked, where it was.
  const middleBefore = (await clothPoint({ page, panel: 'front', x: 0.5, y: 0.5 }))!
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()

  for (let step = 1; step <= 10; step += 1) {
    await page.mouse.move(at.x + step * 12, at.y)
  }

  await page.mouse.up()
  await stageStill({ page })
  await expect(settings(page)).toHaveCount(0)
  const middleAfter = await clothPoint({ page, panel: 'front', x: 0.5, y: 0.5 })
  expect(middleAfter === null || Math.abs(middleAfter.x - middleBefore.x) > 8, 'the garment turned').toBe(true)
  const after = (await savedTrims({ page })).find((each) => each.id === zip.id)!
  expect({ x: after.x, y: after.y }).toEqual({ x: zip.x, y: zip.y })
})
