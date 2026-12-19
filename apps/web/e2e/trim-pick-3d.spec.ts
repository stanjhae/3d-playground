import { expect, type Locator, type Page, type TestInfo, test } from '@playwright/test'

import { chooseTool, clothPoint, deleteAccounts, expectSaved, fingers, newEmail, signIn, stageStill } from './helpers'

/**
 * Pockets and buttons on the 3D garment (client review, 19 Dec: "they can
 * be resized but not moved", the graphic underneath was grabbed instead).
 * With Pockets & buttons open, a press on a trim picks it and a drag moves
 * it across the garment; a print beneath is never picked, and the garment
 * doesn't turn. A tap on bare cloth lets go; a drag there, or two fingers,
 * still turn the garment. "Mirror as a pair" makes a twin across the
 * centre front that moves with it; a button's row control lays out evenly
 * spaced buttons down the placket. By finger on a 392 px phone
 * (`chromium-touch`) and by mouse at laptop width (`chromium`).
 */

test.skip(process.env.VITE_FLP_TRIMS !== 'true', 'Trims are off')

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type Saved = { id: string; panel: string; x: number; y: number; w?: number; h?: number }
type Point = { x: number; y: number }

const touch = (testInfo: TestInfo) => testInfo.project.name === 'chromium-touch'

async function saved({ page }: { page: Page }): Promise<{ pockets: Saved[]; buttons: Saved[]; image: { x: number; y: number; scale: number } | null }> {
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const content = (await response.json()).head?.content ?? {}
    const trims = content.trims ?? {}
    const image = (content.panels?.front?.layers ?? []).find((layer: { kind: string }) => layer.kind === 'image') ?? null
    return { pockets: trims.pockets ?? [], buttons: trims.buttons ?? [], image: image && { x: image.x, y: image.y, scale: image.scale } }
  }, designId)
}

const settings = (page: Page) => page.getByTestId('garment-trim-tools')
const handles = (page: Page) => page.locator('[data-resize-handle]:visible')
const said = (page: Page) => page.locator('p.sr-only[role="status"]')

async function press({ testInfo, locator }: { testInfo: TestInfo; locator: Locator }) {
  if (touch(testInfo)) {
    await locator.tap()
  } else {
    await locator.click()
  }
}

async function tapAt({ page, testInfo, at }: { page: Page; testInfo: TestInfo; at: Point }) {
  if (touch(testInfo)) {
    await (await fingers({ page })).tap(at)
  } else {
    await page.mouse.click(at.x, at.y)
  }
}

async function drag({ page, testInfo, from, to }: { page: Page; testInfo: TestInfo; from: Point; to: Point }) {
  if (touch(testInfo)) {
    await (await fingers({ page })).swipe([{ from, to }], 14)
    return
  }

  await page.mouse.move(from.x, from.y)
  await page.mouse.down()

  for (let step = 1; step <= 14; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 14, from.y + ((to.y - from.y) * step) / 14)
  }

  await page.mouse.up()
}

/** Where a panel point is on the 3D garment, on screen. */
async function onScreen({ page, at }: { page: Page; at: { panel: string; x: number; y: number } }) {
  const point = await clothPoint({ page, panel: at.panel, x: at.x, y: at.y })
  expect(point, `${at.panel} ${at.x.toFixed(2)}, ${at.y.toFixed(2)} is in view`).not.toBeNull()
  return { x: point!.x, y: point!.y }
}

/** A point of bare front cloth that the stage itself gets (not the action bar riding beside the selection). */
async function bareCloth({ page }: { page: Page }) {
  for (const at of [{ x: 0.8, y: 0.85 }, { x: 0.2, y: 0.85 }, { x: 0.8, y: 0.3 }, { x: 0.2, y: 0.3 }]) {
    const point = await clothPoint({ page, panel: 'front', ...at })

    if (point && (await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', point))) {
      return point
    }
  }

  throw new Error('No bare front cloth in view')
}

async function start({ page, testInfo, label }: { page: Page; testInfo: TestInfo; label: string }) {
  if (touch(testInfo)) {
    await page.setViewportSize({ width: 392, height: 850 })
  }

  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await press({ testInfo, locator: page.getByRole('button', { name: 'Create a T-shirt' }) })
  await expect(page).toHaveURL(/\/create\?cloud=/)
}

async function garmentFront({ page, testInfo }: { page: Page; testInfo: TestInfo }) {
  const garment = page.getByRole('radio', { name: '3D view' })

  if (await garment.isVisible()) {
    await press({ testInfo, locator: garment })
  }

  await press({ testInfo, locator: page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front' }) })
  await stageStill({ page })
}

test('a pocket placed over a graphic is moved by dragging it on the 3D garment; the graphic stays and the garment does not turn', async ({ page }, testInfo) => {
  test.skip(!['chromium', 'chromium-touch'].includes(testInfo.project.name), 'Phone and laptop')
  test.setTimeout(300_000)
  await start({ page, testInfo, label: 'trim-move-3d' })

  // A graphic on the front, then a pocket put right on top of it.
  await chooseTool({ page, tool: 'Graphics' })
  await press({ testInfo, locator: page.locator('button[draggable="true"]').first() })
  await expect.poll(async () => (await saved({ page })).image, { timeout: 30_000 }).not.toBeNull()
  const image = (await saved({ page })).image!
  await chooseTool({ page, tool: 'Pockets & buttons' })
  await garmentFront({ page, testInfo })
  await press({ testInfo, locator: page.getByTestId('garment-trims').getByRole('button', { name: /Add pocket|Add patch pocket/ }).first() })
  const graphicAt = await onScreen({ page, at: { panel: 'front', x: image.x, y: image.y } })
  await tapAt({ page, testInfo, at: graphicAt })
  await expect.poll(async () => (await saved({ page })).pockets.length, { timeout: 30_000 }).toBe(1)
  const pocket = (await saved({ page })).pockets[0]!
  await stageStill({ page })

  // Pressed and dragged down 60 px: the pocket moves, picked; the graphic stays; the garment holds still.
  const middleBefore = (await clothPoint({ page, panel: 'front', x: 0.5, y: 0.9 }))!
  const from = await onScreen({ page, at: pocket })
  await drag({ page, testInfo, from, to: { x: from.x, y: from.y + 60 } })
  await expect.poll(async () => (await saved({ page })).pockets[0]!.y, { timeout: 30_000 }).toBeLessThan(pocket.y - 0.04)
  await expect(settings(page)).toHaveAttribute('aria-label', 'Pocket 1 settings')
  await expect(said(page)).toHaveText(/Pocket 1 moved/)
  const after = await saved({ page })
  expect(after.image).toEqual(image)
  const middleAfter = (await clothPoint({ page, panel: 'front', x: 0.5, y: 0.9 }))!
  expect(Math.hypot(middleAfter.x - middleBefore.x, middleAfter.y - middleBefore.y), 'the garment held still').toBeLessThan(3)
  // Its corner handles still resize it.
  await expect.poll(() => handles(page).count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)

  // A tap on bare cloth lets go; a drag there turns the garment.
  const bare = await bareCloth({ page })
  await tapAt({ page, testInfo, at: bare })
  await expect(settings(page)).toHaveCount(0)
  await drag({ page, testInfo, from: bare, to: { x: bare.x + 90, y: bare.y } })
  await stageStill({ page })
  const turned = await clothPoint({ page, panel: 'front', x: 0.5, y: 0.9 })
  expect(turned === null || Math.abs(turned.x - middleAfter.x) > 8, 'the garment turned').toBe(true)
  expect((await saved({ page })).pockets[0]!.y).toBe(after.pockets[0]!.y)
})

test('Mirror as a pair makes a twin across the centre front that moves with it; a button row is spaced evenly down the placket', async ({ page }, testInfo) => {
  test.skip(!['chromium', 'chromium-touch'].includes(testInfo.project.name), 'Phone and laptop')
  test.setTimeout(300_000)
  await start({ page, testInfo, label: 'trim-pair-row' })
  await chooseTool({ page, tool: 'Pockets & buttons' })
  await garmentFront({ page, testInfo })

  // A pocket on the left chest, then its twin.
  await press({ testInfo, locator: page.getByTestId('garment-trims').getByRole('button', { name: /Add pocket|Add patch pocket/ }).first() })
  await tapAt({ page, testInfo, at: await onScreen({ page, at: { panel: 'front', x: 0.32, y: 0.62 } }) })
  await expect.poll(async () => (await saved({ page })).pockets.length, { timeout: 30_000 }).toBe(1)
  await press({ testInfo, locator: page.getByRole('button', { name: 'Mirror Pocket 1 as a pair' }).first() })
  await expect.poll(async () => (await saved({ page })).pockets.length, { timeout: 30_000 }).toBe(2)
  const [one, two] = (await saved({ page })).pockets
  expect(two!.x).toBeCloseTo(1 - one!.x, 3)
  expect(two!.y).toBeCloseTo(one!.y, 3)

  // Dragging one down moves both, still mirrored.
  await stageStill({ page })
  const from = await onScreen({ page, at: one! })
  await drag({ page, testInfo, from, to: { x: from.x, y: from.y + 50 } })
  await expect.poll(async () => (await saved({ page })).pockets[0]!.y, { timeout: 30_000 }).toBeLessThan(one!.y - 0.03)
  const pair = (await saved({ page })).pockets
  expect(pair[1]!.y).toBeCloseTo(pair[0]!.y, 3)
  expect(pair[1]!.x).toBeCloseTo(1 - pair[0]!.x, 3)

  // A button, and a row of three down the placket, evenly spaced; then four.
  await press({ testInfo, locator: page.getByRole('button', { name: 'Deselect' }).first() })
  const buttonsGroup = page.getByTestId('garment-trims').getByRole('button', { name: /^Buttons/ })

  if ((await buttonsGroup.getAttribute('aria-expanded')) === 'false') {
    await press({ testInfo, locator: buttonsGroup })
  }

  await press({ testInfo, locator: page.getByTestId('garment-trims').getByRole('button', { name: 'Add button' }) })
  await tapAt({ page, testInfo, at: await onScreen({ page, at: { panel: 'front', x: 0.5, y: 0.5 } }) })
  await expect.poll(async () => (await saved({ page })).buttons.length, { timeout: 30_000 }).toBe(1)
  const more = page.getByRole('button', { name: 'More buttons in the row' })
  await press({ testInfo, locator: more })
  await expect.poll(async () => (await saved({ page })).buttons.length, { timeout: 30_000 }).toBe(2)
  await press({ testInfo, locator: more })
  await expect.poll(async () => (await saved({ page })).buttons.length, { timeout: 30_000 }).toBe(3)
  await press({ testInfo, locator: more })
  await expect.poll(async () => (await saved({ page })).buttons.length, { timeout: 30_000 }).toBe(4)
  const row = (await saved({ page })).buttons
  const xs = new Set(row.map((each) => each.x.toFixed(3)))
  expect(xs.size, 'all on one placket line').toBe(1)
  const ys = row.map((each) => each.y).sort((a, b) => b - a)
  const gaps = ys.slice(1).map((y, index) => ys[index]! - y)
  expect(Math.max(...gaps) - Math.min(...gaps), 'evenly spaced').toBeLessThan(0.005)
  await expect(page.locator('output[aria-label="Buttons in the row"]')).toHaveText('4')
})
