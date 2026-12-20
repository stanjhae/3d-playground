import { devices, expect, type Page, test } from '@playwright/test'

import { barEntryIds, deleteAccounts, expectSaved, newEmail, openPanel, signIn, STUDIO_STAGE } from './helpers'

/**
 * The rough edges left after the client's 11 Dec review (15 Dec): the
 * garment's size on a short phone, the stage notes over the hem, Next
 * skipping Upload, the untitled Publish panel, the pocket type before Add
 * pocket, and Edit sketch / Pattern under the garment on the Garment step.
 *
 * `EVIDENCE_DIR` saves a screenshot of each at the size it is checked at
 * (docs/evidence), before and after.
 */

const emails: string[] = []
test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const EVIDENCE = process.env.EVIDENCE_DIR

/** The client's Android: a Pixel 7's touch and pixel ratio (its browser type is the project's). */
const { defaultBrowserType: _browser, ...PHONE } = devices['Pixel 7']

async function evidence({ page, name }: { page: Page; name: string }) {
  if (EVIDENCE) {
    await page.screenshot({ path: `${EVIDENCE}/${name}.png` })
  }
}

type Box = { x: number; y: number; width: number; height: number }

/**
 * The garment as drawn, in page pixels, and the canvas's own box. Read with
 * the stage's own hit test (`flvPanelPointAt`, the lookup a drop uses), so
 * the stage's lit backdrop never counts as cloth and nothing laid over the
 * canvas hides it: a coarse grid, then each edge to the pixel.
 */
async function garmentBox({ page }: { page: Page }): Promise<{ garment: Box; stage: Box }> {
  return page.locator(STUDIO_STAGE).evaluate((node) => {
    type Probe = (clientX: number, clientY: number) => unknown
    const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt
    const rect = node.getBoundingClientRect()
    const stage = { x: rect.left, y: rect.top, width: rect.width, height: rect.height }

    if (!probe) {
      throw new Error('The stage has no hit test yet')
    }

    const hit = (x: number, y: number) => x >= 0 && y >= 0 && x <= rect.width && y <= rect.height && probe(rect.left + x, rect.top + y) !== null
    const STEP = 6
    const b = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
    for (let y = 0; y <= rect.height; y += STEP) {
      for (let x = 0; x <= rect.width; x += STEP) {
        if (hit(x, y)) {
          b.left = Math.min(b.left, x)
          b.right = Math.max(b.right, x)
          b.top = Math.min(b.top, y)
          b.bottom = Math.max(b.bottom, y)
        }
      }
    }

    if (!Number.isFinite(b.top)) {
      return { stage, garment: { x: stage.x, y: stage.y, width: 0, height: 0 } }
    }

    const rowHit = (y: number) => {
      for (let x = b.left - STEP; x <= b.right + STEP; x += 1) if (hit(x, y)) return true
      return false
    }
    const columnHit = (x: number) => {
      for (let y = b.top - STEP; y <= b.bottom + STEP; y += 1) if (hit(x, y)) return true
      return false
    }
    let top = b.top
    while (top > b.top - STEP && rowHit(top - 1)) top -= 1
    let bottom = b.bottom
    while (bottom < b.bottom + STEP && rowHit(bottom + 1)) bottom += 1
    let left = b.left
    while (left > b.left - STEP && columnHit(left - 1)) left -= 1
    let right = b.right
    while (right < b.right + STEP && columnHit(right + 1)) right += 1

    return { stage, garment: { x: rect.left + left, y: rect.top + top, width: right - left + 1, height: bottom - top + 1 } }
  })
}

/** Waits for the camera to settle on what the stage shows (it is measured every 400 ms). */
async function settled({ page }: { page: Page }) {
  let last = 0
  await expect(async () => {
    const { garment } = await garmentBox({ page })
    const same = Math.abs(garment.height - last) < 1.5
    last = garment.height
    expect(same).toBe(true)
  }).toPass({ timeout: 30_000, intervals: [800] })
  return garmentBox({ page })
}

/** Text's Tap to place: armed, the stage says where to put the word. */
async function armTapToPlace({ page }: { page: Page }) {
  const arm = page.getByRole('button', { name: 'Tap to place' }).filter({ visible: true })
  if ((await arm.getAttribute('aria-pressed')) !== 'true') {
    await arm.click()
  }
  await expect(arm).toHaveAttribute('aria-pressed', 'true')
}

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

// "Pockets & buttons" is the Sewing pattern & pockets entry now (17 Dec), an advanced one.
const barTool = (page: Page, name: string) =>
  page
    .getByRole('radiogroup', { name: 'Tools' })
    .getByRole('radio', name === 'Pockets & buttons' ? { name: 'Sewing pattern & pockets, advanced', exact: true } : { name, exact: true })

async function newTee({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=select/)
  await expectSaved({ page })
}

test.describe('on the client’s phone', () => {
  test.use(PHONE)

  for (const viewport of [
    { width: 392, height: 850 },
    { width: 360, height: 640 },
  ]) {
    test(`the garment fills at least 80% of the stage, the same size on every tool, at ${viewport.width} x ${viewport.height}`, async ({ page }) => {
      test.setTimeout(300_000)
      await page.setViewportSize(viewport)
      await newTee({ page, label: 'fill' })

      const heights: Record<string, number> = {}
      const record = async (tool: string) => {
        const { garment, stage } = await settled({ page })
        heights[tool] = garment.height
        test.info().annotations.push({ type: 'fill', description: `${tool}: ${garment.height.toFixed(0)} of ${stage.height.toFixed(0)} px (${((garment.height / stage.height) * 100).toFixed(0)}%)` })
        // Of the stage: the canvas the garment is drawn on, between the header and the tool sheet.
        expect(garment.height / stage.height, `${tool}: garment ${garment.height.toFixed(0)} of stage ${stage.height.toFixed(0)}`).toBeGreaterThanOrEqual(0.8)
      }

      await settled({ page })
      await evidence({ page, name: `1-garment-size-${viewport.width}x${viewport.height}-garment` })
      await record('Garment')
      await openPanel({ page, name: 'Colour & fabric', tap: true })
      await record('Colour & fabric')
      for (const tool of ['Draw', 'Text', 'Graphics', 'Upload', 'Pockets & buttons']) {
        await barTool(page, tool).tap()
        if (tool === 'Draw') {
          await settled({ page })
          await evidence({ page, name: `1-garment-size-${viewport.width}x${viewport.height}-draw` })
        }
        await record(tool)
      }
      await openPanel({ page, name: 'Publish', tap: true })
      await record('Publish')

      // The same size on every tool: within 2% of the Garment step's.
      for (const [tool, height] of Object.entries(heights)) {
        expect(Math.abs(height - heights.Garment!) / heights.Garment!, `${tool} ${height.toFixed(0)} vs Garment ${heights.Garment!.toFixed(0)}`).toBeLessThanOrEqual(0.02)
      }
    })
  }

  test('the Draw and Text notes never cover the garment', async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width: 392, height: 850 })
    await newTee({ page, label: 'notes-phone' })

    await barTool(page, 'Draw').tap()
    const draw = page.locator('[data-draw-stage-note]').filter({ visible: true })
    await expect(draw).toContainText('Two fingers turn the garment.')
    const drawn = await settled({ page })
    await evidence({ page, name: '2-notes-392-draw' })
    expect(overlaps((await draw.boundingBox())!, drawn.garment), 'Draw note over the garment').toBe(false)

    await barTool(page, 'Text').tap()
    await page.getByPlaceholder('Your text').fill('HELLO')
    await armTapToPlace({ page })
    // Said in the Text panel (and on the stage, where it shows): none of it over the garment.
    const place = page.getByText('Tap the garment where the text goes.', { exact: true }).filter({ visible: true })
    await expect(place.first()).toBeVisible()
    const texted = await settled({ page })
    await evidence({ page, name: '2-notes-392-text' })
    for (const note of await place.all()) {
      expect(overlaps((await note.boundingBox())!, texted.garment), 'Text note over the garment').toBe(false)
    }
  })

  test('Next walks every tool in the bar’s order, Upload included, and Upload says how to go on without a picture', async ({ page }) => {
    test.setTimeout(150_000)
    await page.setViewportSize({ width: 392, height: 850 })
    await newTee({ page, label: 'next-upload' })
    const tools = page.locator('[data-studio-part="tools"]')
    const walked: string[] = []

    for (let step = 0; step < 12; step += 1) {
      const next = tools.getByRole('button', { name: /^Next: / })
      if ((await next.count()) === 0) break
      const name = (await next.textContent())!.replace(/^Next: /, '').trim()
      await next.tap()
      walked.push(name)

      if (name === 'Upload' || (name === 'Pockets & buttons' && !walked.includes('Upload'))) {
        await evidence({ page, name: '3-next-upload-392' })
      }

      if (name === 'Upload') {
        const empty = tools.locator('[data-tool-empty="upload"]')
        await expect(empty).toContainText('No picture to hand?')
        await expect(empty).toContainText('Next')
      }
    }

    // The phone bar's order.
    const bar = await page.locator('[data-bar-scroller] [data-rail-entry]').evaluateAll((entries) => entries.map((entry) => entry.getAttribute('data-rail-entry')))
    expect(bar).toEqual(barEntryIds())
    // Next walks the basic entries only (17 Dec): Upload goes to Publish.
    expect(walked).toEqual(['Colour & fabric', 'Patterns', 'Draw', 'Text', 'Graphics', 'Upload', 'Publish'])
  })

  test('the Publish panel has the panels’ bold title', async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 392, height: 850 })
    await newTee({ page, label: 'publish-title' })
    await openPanel({ page, name: 'Publish', tap: true })
    await expect(page.getByRole('region', { name: 'Publish' }).filter({ visible: true })).toBeVisible()
    await page.getByRole('region', { name: 'Publish' }).filter({ visible: true }).scrollIntoViewIfNeeded()
    await evidence({ page, name: '4-publish-title-392' })
    await expectPanelTitle({ page, name: 'Publish' })
  })

  test('the pocket type is chosen by picture before Add pocket, and Add pocket adds that type', async ({ page }) => {
    test.setTimeout(150_000)
    await page.setViewportSize({ width: 392, height: 850 })
    await newTee({ page, label: 'pocket-type' })
    await barTool(page, 'Pockets & buttons').tap()
    const panel = page.getByTestId('garment-trims')
    await expect(panel).toBeVisible()
    await evidence({ page, name: '5-pocket-type-392' })
    const types = panel.getByRole('radiogroup', { name: 'Pocket type' })
    await expect(types).toBeVisible()
    await expect(types.getByRole('radio')).toHaveText(['Patch', 'Chest', 'Cargo with flap', 'Woven label'])
    // Patch, the plain pocket, until another is picked; each has its picture.
    await expect(types.getByRole('radio', { name: 'Patch' })).toHaveAttribute('aria-checked', 'true')
    await expect(types.locator('svg')).toHaveCount(4)
    // Before Add pocket, in the order it is read.
    const add = panel.getByRole('button', { name: 'Add pocket' })
    expect((await types.boundingBox())!.y).toBeLessThan((await add.boundingBox())!.y)
    for (const radio of await types.getByRole('radio').all()) {
      const box = (await radio.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.width).toBeGreaterThanOrEqual(44)
    }

    await types.getByRole('radio', { name: 'Cargo with flap' }).tap()
    await expect(types.getByRole('radio', { name: 'Cargo with flap' })).toHaveAttribute('aria-checked', 'true')
    // From the keyboard it goes straight on the side being worked on: a cargo pocket, 17 x 19 cm with its flap.
    await add.focus()
    await page.keyboard.press('Enter')
    const designId = new URL(page.url()).searchParams.get('cloud')!
    const saved = () =>
      page.evaluate(async (id) => {
        const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
        const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
        return ((await response.json()).head?.content?.trims?.pockets ?? []) as Array<Record<string, unknown>>
      }, designId)
    await expect.poll(async () => (await saved()).length, { timeout: 30_000 }).toBe(1)
    expect((await saved())[0]).toMatchObject({ panel: 'front', w: 170, h: 190, flap: { h: 55, button: true }, pleat: true })
  })

  test('Edit sketch and Pattern are two buttons under the garment on the Garment step, each where it applies', async ({ page }) => {
    test.setTimeout(150_000)
    await page.setViewportSize({ width: 392, height: 850 })
    await newTee({ page, label: 'garment-actions' })
    await expectGarmentActions({ page, name: '6-garment-actions-392' })
  })
})

async function expectPanelTitle({ page, name }: { page: Page; name: string }) {
  const region = page.getByRole('region', { name }).filter({ visible: true })
  const title = region.getByRole('heading', { level: 2, name, exact: true })
  await expect(title).toBeVisible()
  // The same bold title as the other panels (`panelTitleClass`).
  const style = await title.evaluate((node) => ({ weight: getComputedStyle(node).fontWeight, size: getComputedStyle(node).fontSize }))
  const garment = await page.evaluate(() => {
    const probe = document.createElement('h2')
    probe.className = 'font-display text-base font-extrabold text-flv-ink'
    document.body.append(probe)
    const { fontWeight, fontSize } = getComputedStyle(probe)
    probe.remove()
    return { weight: fontWeight, size: fontSize }
  })
  expect(style).toEqual(garment)
}

async function expectGarmentActions({ page, name }: { page: Page; name: string }) {
  await expect(page.getByTestId('garment-chosen').filter({ visible: true })).toBeVisible()
  await evidence({ page, name })
  const actions = page.getByRole('group', { name: 'Garment actions' }).filter({ visible: true })
  await expect(actions).toBeVisible()
  // A tee with no sketch: Pattern applies, Edit sketch does not.
  await expect(actions.getByRole('button', { name: 'Pattern' })).toBeVisible()
  await expect(actions.getByRole('button', { name: 'Edit sketch' })).toHaveCount(0)
  // Under the garment: right after the garment's own card, before the shape controls.
  const chosen = page.getByTestId('garment-chosen').filter({ visible: true })
  expect((await actions.boundingBox())!.y).toBeGreaterThan((await chosen.locator('p').first().boundingBox())!.y)
  for (const button of await actions.getByRole('button').all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }

  // Pattern opens the pattern editor.
  await actions.getByRole('button', { name: 'Pattern' }).click()
  await expect(page.getByRole('switch', { name: 'Pattern' })).toBeChecked({ timeout: 30_000 })
  await expect(page.getByTestId('pattern-switch')).toBeInViewport()
  await evidence({ page, name: `${name}-pattern` })

  // A drawn garment: its sketch is kept for the design, and Edit sketch opens it.
  const designId = new URL(page.url()).searchParams.get('cloud')!
  await page.evaluate((id) => {
    localStorage.setItem(
      `flv.sketch.v1.${id}`,
      JSON.stringify({ v: 1, mirror: true, points: [{ x: 0, y: 300 }, { x: 180, y: 320 }, { x: 220, y: 900 }, { x: 0, y: 900 }] }),
    )
  }, designId)
  await page.reload()
  await expectSaved({ page })
  const edit = actions.getByRole('button', { name: 'Edit sketch' })
  await expect(edit).toBeVisible()
  await evidence({ page, name: `${name}-sketch` })
  await edit.click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

test.describe('on a laptop', () => {
  test.use({ viewport: { width: 1366, height: 768 } })

  test('the Draw and Text notes never cover the garment', async ({ page }) => {
    test.setTimeout(180_000)
    await newTee({ page, label: 'notes-laptop' })
    await barTool(page, 'Text').click()
    await page.getByPlaceholder('Your text').fill('HELLO')
    await armTapToPlace({ page })
    const place = page.locator('[data-place-stage-note]').filter({ visible: true })
    await expect(place).toContainText('Click the garment where the text goes')
    const texted = await settled({ page })
    await evidence({ page, name: '2-notes-1366-text' })
    expect(overlaps((await place.boundingBox())!, texted.garment), 'Text note over the garment').toBe(false)

    await barTool(page, 'Draw').click()
    await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Orbit' }).click()
    const draw = page.locator('[data-draw-stage-note]').filter({ visible: true })
    await expect(draw).toBeVisible()
    const drawn = await settled({ page })
    await evidence({ page, name: '2-notes-1366-draw' })
    expect(overlaps((await draw.boundingBox())!, drawn.garment), 'Draw note over the garment').toBe(false)
  })

  test('the Publish panel’s title, the pocket type and the Garment actions at laptop width', async ({ page }) => {
    test.setTimeout(180_000)
    await newTee({ page, label: 'laptop-panels' })
    await openPanel({ page, name: 'Publish' })
    await expect(page.getByRole('region', { name: 'Publish' }).filter({ visible: true })).toBeVisible()
    await evidence({ page, name: '4-publish-title-1366' })
    await expectPanelTitle({ page, name: 'Publish' })
    await barTool(page, 'Pockets & buttons').click()
    await expect(page.getByTestId('garment-trims')).toBeVisible()
    await evidence({ page, name: '5-pocket-type-1366' })
    await expect(page.getByTestId('garment-trims').getByRole('radiogroup', { name: 'Pocket type' })).toBeVisible()
    await openPanel({ page, name: 'Garment' })
    await expectGarmentActions({ page, name: '6-garment-actions-1366' })
  })
})
