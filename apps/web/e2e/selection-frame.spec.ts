import { expect, type Locator, type Page, type TestInfo, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectSaved, fingers, newEmail, panelCanvas, showPanels, signIn, stageStill } from './helpers'

/**
 * The selection frame, Word-style, on a flat side and on the 3D garment
 * (client review, 19 Dec): a rotate handle on a stalk that snaps at 45°,
 * side handles that stretch one side, Flip horizontal and Flip vertical in
 * the action bar, which rides beside the selection without covering a
 * handle. By finger on a 392 px phone (`chromium-touch`) and by mouse at
 * laptop width (`chromium`).
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type Point = { x: number; y: number }
type SavedLayer = { kind: string; content?: string; x: number; y: number; scale: number; scaleY?: number; rotation: number; flipX?: true; flipY?: true }

const touch = (testInfo: TestInfo) => testInfo.project.name === 'chromium-touch'

/** The saved front's text and image layers. */
async function savedFront({ page }: { page: Page }): Promise<SavedLayer[]> {
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const { head } = await response.json()
    return (head.content.panels.front.layers as SavedLayer[]).filter((layer) => layer.kind === 'text' || layer.kind === 'image')
  }, designId)
}

/** A turn in degrees, whichever unit the store keeps. */
function degrees(rotation: number) {
  return Math.abs(rotation) > Math.PI * 2 + 0.01 ? rotation : (rotation * 180) / Math.PI
}

/** A drag by mouse, or by one finger on the phone. */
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

async function press({ testInfo, locator }: { testInfo: TestInfo; locator: Locator }) {
  if (touch(testInfo)) {
    await locator.tap()
  } else {
    await locator.click()
  }
}

/** `point` turned round `centre` by `degrees` clockwise on screen. */
function turned({ centre, point, by }: { centre: Point; point: Point; by: number }) {
  const angle = (by * Math.PI) / 180
  const dx = point.x - centre.x
  const dy = point.y - centre.y
  return { x: centre.x + dx * Math.cos(angle) - dy * Math.sin(angle), y: centre.y + dx * Math.sin(angle) + dy * Math.cos(angle) }
}

async function middleOf(locator: Locator) {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The visible 3D handles' middles. */
async function cornerMiddles({ page }: { page: Page }) {
  return page.locator('[data-resize-handle]:visible').evaluateAll((each) =>
    each.map((element) => {
      const rect = element.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    }),
  )
}

/** The flat front's frame, on the page (its handles are drawn on the canvas, `data-selection-frame`). */
async function flatFrame({ page }: { page: Page }) {
  const canvas = panelCanvas({ page, panel: 'Front' })
  await expect(canvas).toHaveAttribute('data-selection-frame', /rotate/)
  const box = (await canvas.boundingBox())!
  const frame = JSON.parse((await canvas.getAttribute('data-selection-frame'))!) as { centre: number[]; corners: number[][]; edges: number[][] | null; rotate: number[] }
  const at = ([x, y]: number[]) => ({ x: box.x + x!, y: box.y + y! })
  return { centre: at(frame.centre), corners: frame.corners.map(at), edges: frame.edges?.map(at) ?? null, rotate: at(frame.rotate) }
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

/** The 3D garment from the front, on a phone its own view. */
async function garmentFront({ page, testInfo }: { page: Page; testInfo: TestInfo }) {
  const garment = page.getByRole('radio', { name: '3D view' })

  if (await garment.isVisible()) {
    await press({ testInfo, locator: garment })
  }

  await press({ testInfo, locator: page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front' }) })
  await stageStill({ page })
}

test('a word turns by its rotate handle on the 3D garment and on its flat side, snapping at 45°, and flips both ways', async ({ page }, testInfo) => {
  test.skip(!['chromium', 'chromium-touch'].includes(testInfo.project.name), 'Phone and laptop')
  test.setTimeout(240_000)
  await start({ page, testInfo, label: 'frame-rotate' })
  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill('HELLO')
  // On a phone Enter starts a new line: the button adds the word.
  await press({ testInfo, locator: page.getByRole('button', { name: 'Add text', exact: true }) })
  await expect.poll(async () => (await savedFront({ page })).length, { timeout: 30_000 }).toBe(1)

  // 3D: the rotate handle stands on a stalk above the word, named, a finger's width.
  await garmentFront({ page, testInfo })
  const rotate = page.getByRole('button', { name: 'Rotate handle', exact: true })
  await expect(rotate).toBeVisible({ timeout: 30_000 })
  expect(Math.round((await rotate.boundingBox())!.width)).toBeGreaterThanOrEqual(44)
  await expect(page.getByRole('button', { name: 'Resize from top-left corner' })).toBeVisible()
  const corners = await cornerMiddles({ page })
  expect(corners).toHaveLength(4)
  const centre = corners.reduce((sum, at) => ({ x: sum.x + at.x / 4, y: sum.y + at.y / 4 }), { x: 0, y: 0 })
  const handle = await middleOf(rotate)
  expect(handle.y, 'above the word').toBeLessThan(Math.min(...corners.map((at) => at.y)))

  // The action bar rides beside the frame and covers none of its handles.
  const bar = page.getByTestId('riding-selection-actions').getByTestId('selection-actions')
  await expect(bar).toBeVisible()
  const barBox = (await bar.boundingBox())!
  for (const at of [...corners, handle]) {
    const inside = at.x > barBox.x && at.x < barBox.x + barBox.width && at.y > barBox.y && at.y < barBox.y + barBox.height
    expect(inside, 'a handle under the action bar').toBe(false)
  }

  // A sweep of about 42° clockwise lands on 45°: a gentle snap.
  await drag({ page, testInfo, from: handle, to: turned({ centre, point: handle, by: 42 }) })
  await expect.poll(async () => Math.round(degrees((await savedFront({ page }))[0]!.rotation)), { timeout: 30_000 }).toBe(-45)

  // Flip horizontal, then vertical, from the bar.
  await press({ testInfo, locator: page.getByRole('button', { name: 'Flip horizontal' }).first() })
  await expect.poll(async () => (await savedFront({ page }))[0]!.flipX ?? false, { timeout: 30_000 }).toBe(true)
  await press({ testInfo, locator: page.getByRole('button', { name: 'Flip vertical' }).first() })
  await expect.poll(async () => (await savedFront({ page }))[0]!.flipY ?? false, { timeout: 30_000 }).toBe(true)
  await expect(page.getByRole('button', { name: 'Flip horizontal' }).first()).toHaveAttribute('aria-pressed', 'true')
  // Copy to the other side is its own action, not a flip.
  await expect(page.getByRole('button', { name: 'Copy to other side' }).first()).toBeVisible()

  // Flat: the same frame, its rotate handle on a stalk; turned back to 0 (the word is at -45°: a 45° sweep anticlockwise).
  await showPanels({ page })
  const flat = await flatFrame({ page })
  expect(flat.corners).toHaveLength(4)
  await drag({ page, testInfo, from: flat.rotate, to: turned({ centre: flat.centre, point: flat.rotate, by: -43 }) })
  await expect.poll(async () => Math.round(degrees((await savedFront({ page }))[0]!.rotation)), { timeout: 30_000 }).toBe(0)
})

test('an image stretches by a side handle on its flat side and on the 3D garment', async ({ page }, testInfo) => {
  test.skip(!['chromium', 'chromium-touch'].includes(testInfo.project.name), 'Phone and laptop')
  test.setTimeout(240_000)
  await start({ page, testInfo, label: 'frame-stretch' })
  await chooseTool({ page, tool: 'Graphics' })
  await press({ testInfo, locator: page.locator('button[draggable="true"]').first() })
  await expect.poll(async () => (await savedFront({ page })).length, { timeout: 30_000 }).toBe(1)
  const before = (await savedFront({ page }))[0]!

  // Flat: the right side's handle, dragged out: wider, no taller.
  await showPanels({ page })
  const flat = await flatFrame({ page })
  expect(flat.edges).not.toBeNull()
  const right = flat.edges![1]!
  await drag({ page, testInfo, from: right, to: { x: right.x + (right.x - flat.centre.x) * 0.4, y: right.y + (right.y - flat.centre.y) * 0.4 } })
  await expect.poll(async () => (await savedFront({ page }))[0]!.scale, { timeout: 30_000 }).toBeGreaterThan(before.scale * 1.1)
  const wider = (await savedFront({ page }))[0]!
  expect(wider.scaleY ?? before.scale).toBeCloseTo(before.scaleY ?? before.scale, 3)

  // 3D: its top side's handle, dragged up: taller, no wider.
  await garmentFront({ page, testInfo })
  const top = page.locator('[data-resize-edge="top"]')
  await expect(top).toBeVisible({ timeout: 30_000 })
  await expect(top).toHaveAttribute('aria-label', 'Stretch top side')
  const at = await middleOf(top)
  await drag({ page, testInfo, from: at, to: { x: at.x, y: at.y - 40 } })
  await expect.poll(async () => (await savedFront({ page }))[0]!.scaleY ?? 0, { timeout: 30_000 }).toBeGreaterThan((wider.scaleY ?? wider.scale) * 1.05)
  expect((await savedFront({ page }))[0]!.scale).toBeCloseTo(wider.scale, 3)
})
