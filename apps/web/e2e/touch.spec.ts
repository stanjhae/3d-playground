import { expect, type Page, test } from '@playwright/test'

import { chiffonIsSeeThrough, printShowsOnSheerCloth, surfacesDiffer } from './cloth-look'
import { backInView, expectEverySideShaped, expectFirstZipJacketShaped, turnOnPattern } from './flat-shapes'
import { openPatternPieces, saveDraft } from './garment-step'
import { chooseTool, clothPoint, cloudDesignCount, createTee, deleteAccounts, expectSaved, fingers, newEmail, openEntry, openPanel, panelCanvas, savedStrokes, showPanels, signIn, stageStill, startDesign, STUDIO_STAGE, touchStroke } from './helpers'
import { printSurvivesEveryChange } from './print-survives'
import { expectPrintedPocket } from './printed-2d'

/**
 * Touch input on a phone-sized and an iPad-sized Chromium (Q2): a finger
 * drawn through CDP touch emulation paints one stroke, and the studio fits
 * the screen. Runs in the `chromium-touch` and `ipad` projects only.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/**
 * Shift+arrow presses (10 mm each) that take a new pocket from the chest to
 * near the wearer's right side seam, which the 3/4 view sees side-on: about
 * 30% across the front, where some of its corners hide.
 */
const SIDE_SEAM_KEY = 'ArrowLeft'
const SIDE_SEAM_STEPS = 25

test.beforeEach(({ browserName, hasTouch }) => {
  test.skip(browserName !== 'chromium' || !hasTouch, 'CDP touch emulation: Chromium with hasTouch')
})

test('a finger paints one stroke on the front panel, and the studio fits the screen', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch' })
  emails.push(email)
  await signIn({ page, email })
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)

  await createTee({ page, tool: null })
  // A new design opens on Garment (Phase 2): pick Draw, as a designer would.
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=select/)
  await chooseTool({ page, tool: 'Draw' })
  await expect(page).toHaveURL(/step=design/)
  await showPanels({ page })
  const front = panelCanvas({ page, panel: 'Front' })
  await expect(front).toBeVisible()
  await front.scrollIntoViewIfNeeded()

  await touchStroke({ page, panel: 'Front' })
  await expect.poll(() => savedStrokes({ page }), { timeout: 30_000 }).toHaveLength(1)
  const [points] = await savedStrokes({ page })
  expect(points).toBeGreaterThan(4)

  // Nothing runs off the side: the page never scrolls sideways.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
})

test('nothing covers the garment on any step of a phone-sized studio', async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 768, 'A tablet takes the wide layout')
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-layout' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)

  const rail = page.getByRole('navigation', { name: 'Studio' })

  for (const entry of ['Garment', 'Colour & fabric', 'Draw', 'Publish'] as const) {
    await (entry === 'Draw' ? rail.getByRole('radio', { name: entry, exact: true }).tap() : openPanel({ page, name: entry, tap: true }))
    // Let the header and tools settle before measuring.
    await page.waitForTimeout(400)

    const boxes = await page.evaluate(() => {
      const box = (element: Element | null) => {
        if (!element) return null
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
          ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
          : null
      }

      return {
        stage: box(document.querySelector('[data-studio-part="stage"]')),
        others: [
          ...['header', 'tools', 'publish', 'bar'].map((part) => ({ part, box: box(document.querySelector(`[data-studio-part="${part}"]`)) })),
          ...[...document.querySelectorAll('[aria-label="Hint"]')].map((element) => ({ part: 'hint', box: box(element) })),
        ],
      }
    })

    expect(boxes.stage, `${entry}: the garment stage shows`).not.toBeNull()
    const stage = boxes.stage!
    // The garment keeps a real share of the screen (a quarter at least), not a sliver.
    const viewportHeight = page.viewportSize()!.height
    expect(stage.bottom - stage.top, `${entry}: stage height`).toBeGreaterThanOrEqual(viewportHeight / 4)

    for (const { part, box } of boxes.others) {
      if (!box) continue
      const overlap =
        Math.max(0, Math.min(stage.right, box.right) - Math.max(stage.left, box.left)) *
        Math.max(0, Math.min(stage.bottom, box.bottom) - Math.max(stage.top, box.top))
      // A pixel of shared edge is fine; anything more covers the garment.
      expect(overlap, `${entry}: ${part} covers the stage`).toBeLessThanOrEqual(stage.right - stage.left)
    }
  }
})

/**
 * The header's controls and words, measured where they are drawn: every
 * visible control and the design's name and save state, with what each is.
 */
async function headerParts({ page }: { page: Page }) {
  return page.locator('[data-studio-part="header"]').evaluate((header) => {
    const parts = [
      ...header.querySelectorAll('a[href], button, input, [data-save-indicator], [data-beta-badge], [data-testid="guest-save-status"]'),
    ].filter((element) => !element.closest('[data-save-indicator]') || element.matches('[data-save-indicator]'))
    return parts.flatMap((element) => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      // A reader-only status (1 px, clipped) is not drawn, so it covers nothing.
      if (rect.width <= 2 || rect.height <= 2 || style.visibility === 'hidden' || element.closest('[aria-hidden="true"]')) {
        return []
      }
      const name =
        (element.matches('[data-save-button]') ? 'Save' : null) ??
        element.getAttribute('aria-label') ??
        element.getAttribute('data-testid') ??
        (element.matches('[data-save-button]') ? 'Save' : element.matches('[data-save-indicator]') ? 'save state' : element.matches('input') ? 'design name' : (element as HTMLElement).innerText.trim() || element.tagName)
      return [{ name, control: element.matches('a, button'), left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }]
    })
  })
}

/** Nothing in the header overlaps anything else in it, or runs off the screen; each control is a 44 px target. */
async function expectHeaderClear({ page, where }: { page: Page; where: string }) {
  const width = page.viewportSize()!.width
  // Let a step's header settle (a button goes or comes) before measuring.
  await page.waitForTimeout(300)
  const parts = await headerParts({ page })
  const summary = parts.map((part) => `${part.name} ${Math.round(part.left)}–${Math.round(part.right)}`).join(', ')

  for (const part of parts) {
    expect(part.left, `${where}: ${part.name} starts on screen (${summary})`).toBeGreaterThanOrEqual(0)
    expect(part.right, `${where}: ${part.name} ends on screen (${summary})`).toBeLessThanOrEqual(width + 0.5)
    if (part.control) {
      expect(part.bottom - part.top, `${where}: ${part.name} is 44 px tall`).toBeGreaterThanOrEqual(43.5)
      expect(part.right - part.left, `${where}: ${part.name} is 44 px wide`).toBeGreaterThanOrEqual(43.5)
    }
  }

  for (const [index, a] of parts.entries()) {
    for (const b of parts.slice(index + 1)) {
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      // Touching edges are fine; half a pixel more is an overlap.
      expect(across > 0.5 && down > 0.5, `${where}: ${a.name} overlaps ${b.name} (${summary})`).toBe(false)
    }
  }

  return parts
}

test('a phone header fits its controls side by side at 392, 360 and 320 px, with a long design name too', async ({ page }) => {
  // The client's Android phone is 392 px wide (header overlap, 12 Dec): Save sat on Undo and Redo.
  test.skip(page.viewportSize()!.width >= 768, 'A tablet takes the wide layout')
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-header' })
  emails.push(email)
  await page.setViewportSize({ width: 392, height: 850 })
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })

  const rail = page.getByRole('navigation', { name: 'Studio' })
  const header = page.locator('[data-studio-part="header"]')
  const steps = [
    { name: 'Garment', open: () => rail.getByRole('button', { name: 'Garment', exact: true }).tap() },
    { name: 'Draw', open: () => rail.getByRole('radio', { name: 'Draw', exact: true }).tap() },
  ]

  for (const width of [392, 360, 320]) {
    await page.setViewportSize({ width, height: 850 })
    for (const step of steps) {
      await step.open()
      const parts = await expectHeaderClear({ page, where: `${width} px, ${step.name}` })
      // All five are there: the way out (Save & exit on a phone, client review 21 Dec), Save, Undo, Redo and Publish.
      const names = parts.map((part) => part.name)
      for (const control of ['Save & exit', 'Save', 'Undo', 'Redo', 'Publish']) {
        expect(names, `${width} px, ${step.name}: ${control} shows`).toContain(control)
      }
      // The name keeps room to read a word or two.
      const title = parts.find((part) => part.name === 'design name')
      expect(title && title.right - title.left, `${width} px, ${step.name}: the design's name shows`).toBeGreaterThanOrEqual(48)
    }
  }

  // A long name is cut short with an ellipsis rather than pushing anything aside.
  await page.setViewportSize({ width: 360, height: 850 })
  const title = header.getByRole('textbox', { name: 'Design name' })
  await title.fill('An extremely long design name that would never fit on a phone header row')
  await title.press('Enter')
  await expectHeaderClear({ page, where: '360 px, long name' })
  // Saving now shows on the Save button, and the state is still said to a reader.
  await header.locator('[data-save-button]').tap()
  await expectHeaderClear({ page, where: '360 px, saving' })
  await expect(header.locator('[data-save-indicator]')).toHaveAttribute('role', 'status')
})

test('a guest phone header fits too, with where the design is kept', async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 768, 'A tablet takes the wide layout')
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 392, height: 850 })
  await page.goto('/create?step=design')
  const header = page.locator('[data-studio-part="header"]')
  await expect(header.getByRole('button', { name: 'Undo' })).toBeVisible({ timeout: 60_000 })

  for (const width of [392, 360, 320]) {
    await page.setViewportSize({ width, height: 850 })
    const parts = await expectHeaderClear({ page, where: `guest, ${width} px` })
    const names = parts.map((part) => part.name)
    for (const control of ['Save & exit', 'Undo', 'Redo', 'Publish']) {
      expect(names, `guest, ${width} px: ${control} shows`).toContain(control)
    }
  }
})

test('a phone studio has a one-row header and a bottom bar of every tool in design order, scrolling sideways', async ({ page }) => {
  // The 11 Dec layout (client feedback, Phase 3): from 768 px a tablet takes the wide layout instead.
  test.skip(page.viewportSize()!.width >= 768, 'A tablet takes the wide layout')
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-bar' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })

  const rail = page.getByRole('navigation', { name: 'Studio' })
  const width = page.viewportSize()!.width
  // Garment, its colour, what goes on it, then publishing (client feedback, 11 Dec).
  const order = [
    rail.getByRole('button', { name: 'Garment', exact: true }),
    rail.getByRole('button', { name: 'Colour', exact: true }),
    rail.getByRole('radio', { name: 'Draw', exact: true }),
    rail.getByRole('radio', { name: 'Text', exact: true }),
    rail.getByRole('radio', { name: 'Graphics', exact: true }),
    rail.getByRole('radio', { name: 'Upload', exact: true }),
    ...(process.env.VITE_FLP_SKETCH === 'false' ? [] : [rail.getByRole('radio', { name: 'Edit sketch, advanced', exact: true })]),
    ...(process.env.VITE_FLP_TRIMS === 'false' ? [] : [rail.getByRole('radio', { name: 'Sewing pattern & pockets, advanced', exact: true })]),
    rail.getByRole('button', { name: 'Publish', exact: true }),
  ]
  const scroller = page.locator('[data-bar-scroller]')
  let left = -Infinity

  for (const entry of order) {
    // In this order, left to right along the scrolling row, each 44 px or more to tap.
    const x = await entry.evaluate((node) => (node as HTMLElement).getBoundingClientRect().left + node.closest('[data-bar-scroller]')!.scrollLeft)
    expect(x).toBeGreaterThan(left)
    left = x
    const box = (await entry.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }

  // More than fits: it scrolls, and the edge with more past it says so.
  const fit = await scroller.evaluate((node) => ({ scrollWidth: node.scrollWidth, clientWidth: node.clientWidth }))
  expect(fit.scrollWidth).toBeGreaterThan(fit.clientWidth)
  await expect(page.locator('[data-bar-cue="after"]')).toBeVisible()

  // Choosing Publish (the last) scrolls it into view; the cue moves to the start.
  await scroller.evaluate((node) => node.scrollTo({ left: node.scrollWidth }))
  const publish = rail.getByRole('button', { name: 'Publish', exact: true })
  await publish.tap()
  await expect(publish).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('[data-bar-cue="before"]')).toBeVisible()
  // Back to Garment by the bar, which scrolls it back into view.
  await page.locator('[data-bar-cue="before"]').tap()
  const garment = rail.getByRole('button', { name: 'Garment', exact: true })
  await garment.tap()
  await expect(garment).toBeInViewport({ ratio: 1 })
  // Nothing runs off the page sideways.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  // More stays on screen at the end of the bar.
  const more = rail.getByRole('button', { name: 'More', exact: true })
  const moreBox = (await more.boundingBox())!
  expect(moreBox.x + moreBox.width).toBeLessThanOrEqual(width)

  // The header is one row.
  const header = (await page.locator('[data-studio-part="header"]').boundingBox())!
  expect(header.height).toBeLessThan(72)

  // More keeps only Search and Feedback; Esc closes it again.
  await more.tap()
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  const list = page.locator(`#${await more.getAttribute('aria-controls')}`)
  await expect(list.getByRole('button', { name: 'Search commands' })).toBeVisible()
  // No tool or panel is left in it (the mood board's toggle is there where that flag is on).
  await expect(list.locator('[data-rail-entry]:not([data-rail-entry="mood-board"])')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(more).toHaveAttribute('aria-expanded', 'false')

  // The garment keeps its size from tool to tool: the tool panel rests at about 42% of the screen.
  const stage = page.locator('[data-studio-part="stage"]')
  const heights: number[] = []
  for (const tool of ['Draw', 'Text', 'Graphics'] as const) {
    await rail.getByRole('radio', { name: tool, exact: true }).tap()
    await page.waitForTimeout(300)
    heights.push(Math.round((await stage.boundingBox())!.height))
  }
  await openPanel({ page, name: 'Colour & fabric', tap: true })
  await page.waitForTimeout(300)
  heights.push(Math.round((await stage.boundingBox())!.height))
  expect(new Set(heights).size, `stage heights ${heights.join(', ')}`).toBe(1)

  // The tool sheet drags taller by its grip, and back with the keyboard; the garment gives way.
  const before = heights[0]!
  const grip = page.getByRole('separator', { name: 'Resize tools' })
  await grip.focus()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await stage.boundingBox())!.height).toBeLessThan(before - 40)
})

test('a tablet takes the wide layout: the rail and panel at the left, the garment beside them, no bottom bar', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 768, 'A phone keeps the bottom bar')
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-wide' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })

  // The rail, in design order, top to bottom.
  const rail = page.getByRole('navigation', { name: 'Studio' })
  await expect(rail).toHaveCount(1)
  await expect(page.locator('[data-studio-part="bar"]')).toBeHidden()
  const entries = await rail.locator('[data-rail-entry]').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.railEntry))
  expect(entries.slice(0, 2)).toEqual(['garment', 'cloth'])
  expect(entries).toContain('publish')

  // The garment is right of the panel, and the panel right of the rail.
  const railBox = (await rail.boundingBox())!
  const stage = (await page.locator(STUDIO_STAGE).boundingBox())!
  expect(stage.x).toBeGreaterThan(railBox.x + railBox.width + 200)

  // Flat sides start folded away below xl, with a clear way to show them.
  // A new design opens on Garment (Phase 2); the sides belong to Design.
  await chooseTool({ page, tool: 'Draw' })
  const show = page.getByRole('button', { name: 'Flat 2D sides', exact: true })
  await expect(show).toHaveAttribute('aria-pressed', 'false')
  await show.tap()
  await expect(panelCanvas({ page, panel: 'Front' })).toBeVisible()
  await expect(show).toHaveAttribute('aria-pressed', 'true')
})

test('two fingers on the 3D garment resize the selected graphic', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-pinch' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })

  // A tapped graphic lands mid-front and is selected.
  await chooseTool({ page, tool: 'Graphics' })
  // Tiles are the library's draggable buttons, whatever their names.
  await page.locator('button[draggable="true"]').first().tap()
  const scale = async () => {
    await expectSaved({ page })
    const designId = new URL(page.url()).searchParams.get('cloud')!
    return page.evaluate(async (id) => {
      const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
      const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      const { head } = await response.json()
      type Layer = { kind: string; scale?: number }
      return (head.content.panels.front.layers as Layer[]).find((layer) => layer.kind === 'image')?.scale ?? null
    }, designId)
  }
  await expect.poll(scale, { timeout: 30_000 }).not.toBeNull()
  const before = (await scale())!

  // Two fingers spread apart over the garment.
  const stage = (await page.locator('canvas[aria-describedby="studio-scene-description"]').boundingBox())!
  const cx = stage.x + stage.width / 2
  const cy = stage.y + stage.height / 2
  const cdp = await page.context().newCDPSession(page)
  const fingers = (spread: number) => [
    { x: cx - spread, y: cy, id: 1 },
    { x: cx + spread, y: cy, id: 2 },
  ]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(20) })
  for (let step = 1; step <= 10; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(20 + step * 4) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()

  await expect.poll(async () => (await scale())! > before * 1.3, { timeout: 30_000 }).toBe(true)
})

test('a finger dragging a corner handle on the 3D garment resizes the selected graphic, and one undo puts it back', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-corner' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })

  // A tapped graphic lands mid-front and is selected.
  await chooseTool({ page, tool: 'Graphics' })
  await page.locator('button[draggable="true"]').first().tap()
  const scale = async () => {
    await expectSaved({ page })
    const designId = new URL(page.url()).searchParams.get('cloud')!
    return page.evaluate(async (id) => {
      const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
      const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      const { head } = await response.json()
      type Layer = { kind: string; scale?: number }
      return (head.content.panels.front.layers as Layer[]).find((layer) => layer.kind === 'image')?.scale ?? null
    }, designId)
  }
  await expect.poll(scale, { timeout: 30_000 }).not.toBeNull()
  const before = (await scale())!

  // Its corners carry handles on the garment, a finger's width each.
  const handles = page.locator('[data-resize-handle]:visible')
  await expect.poll(() => handles.count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
  const handle = handles.first()
  const box = (await handle.boundingBox())!
  // A finger's width (a scaled screen can give 43.99998).
  expect(Math.round(box.width)).toBeGreaterThanOrEqual(44)
  expect(Math.round(box.height)).toBeGreaterThanOrEqual(44)
  const all = await handles.evaluateAll((each) =>
    each.map((element) => {
      const rect = element.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    }),
  )
  const middle = all.reduce((sum, at) => ({ x: sum.x + at.x / all.length, y: sum.y + at.y / all.length }), { x: 0, y: 0 })
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  // Out from the graphic's middle, half as far again.
  const out = { x: start.x + (start.x - middle.x) * 0.5, y: start.y + (start.y - middle.y) * 0.5 }

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x, y: start.y, id: 1 }] })
  for (let step = 1; step <= 10; step += 1) {
    const t = step / 10
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + (out.x - start.x) * t, y: start.y + (out.y - start.y) * t, id: 1 }] })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()

  await expect.poll(async () => (await scale())! > before * 1.2, { timeout: 30_000 }).toBe(true)
  // The whole drag is one undo step.
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(async () => (await scale())!, { timeout: 30_000 }).toBeCloseTo(before, 4)
})

test('every corner handle a pocket near the side seam shows in the 3/4 view resizes it (review of #556)', async ({ page }, testInfo) => {
  // Its far corners are round the side: the handles on the near ones were drawn, but a press did nothing.
  test.skip(process.env.VITE_FLP_TRIMS !== 'true', 'Trims are off')
  // The pocket's place (SIDE_SEAM_STEPS) is where the phone's 3/4 view half-hides it; the iPad's wide layout frames the garment differently.
  test.skip(testInfo.project.name !== 'chromium-touch', 'Phone-sized only')
  test.setTimeout(180_000)
  const email = newEmail({ label: 'touch-pocket-corner' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  const pocket = async () => {
    await expectSaved({ page })
    const designId = new URL(page.url()).searchParams.get('cloud')!
    return page.evaluate(async (id) => {
      const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
      const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      type Pocket = { x: number; w: number; h: number }
      return ((await response.json()).head?.content?.trims?.pockets as Pocket[] | undefined)?.[0] ?? null
    }, designId)
  }

  // A pocket on the front, moved by keys towards a side seam.
  await chooseTool({ page, tool: 'Pockets & buttons' })
  // On the flat side, where a trim takes the arrow keys.
  const flat = page.getByRole('radio', { name: 'Flat view' })

  if (await flat.isVisible()) {
    await flat.tap()
  }

  await page.getByTestId('garment-trims').getByRole('button', { name: 'Add pocket' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-garment-trim="pocket-1"]')).toBeFocused()
  await expect.poll(pocket, { timeout: 30_000 }).not.toBeNull()
  const placedAt = (await pocket())!.x

  const onFlat = page.locator('[data-garment-trim="pocket-1"]')

  // One press at a time: each moves the pocket from where the last one left it.
  for (let step = 0; step < SIDE_SEAM_STEPS; step += 1) {
    const was = (await onFlat.boundingBox())!.x
      await page.keyboard.press(`Shift+${SIDE_SEAM_KEY}`)
    await expect.poll(async () => (await onFlat.boundingBox())!.x).not.toBe(was)
  }

  await expect.poll(async () => (await pocket())!.x, { timeout: 60_000 }).toBeLessThan(placedAt - 0.3)

  // The 3D garment, from the 3/4 view.
  const garment = page.getByRole('radio', { name: '3D view' })

  if (await garment.isVisible()) {
    await garment.tap()
  }

  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: '3/4' }).tap()
  await stageStill({ page })
  const handles = page.locator('[data-resize-handle]:visible')
  await expect.poll(() => handles.count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(1)
  const shown = await handles.evaluateAll((each) => each.map((element) => element.getAttribute('data-resize-handle')!))

  for (const corner of shown) {
    const before = (await pocket())!.w
    const all = await handles.evaluateAll((each) =>
      each.map((element) => {
        const rect = element.getBoundingClientRect()
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }),
    )
    const box = (await page.locator(`[data-resize-handle="${corner}"]`).boundingBox())!
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const middle = all.length > 1 ? all.reduce((sum, at) => ({ x: sum.x + at.x / all.length, y: sum.y + at.y / all.length }), { x: 0, y: 0 }) : { x: start.x - 30, y: start.y - 30 }
    const length = Math.max(1, Math.hypot(start.x - middle.x, start.y - middle.y))
    // Out from the pocket, 30 px.
    const out = { x: start.x + ((start.x - middle.x) / length) * 30, y: start.y + ((start.y - middle.y) / length) * 30 }
    const touch = await fingers({ page })
    await touch.swipe([{ from: start, to: out }], 10)
    await expect.poll(async () => (await pocket())!.w, { timeout: 30_000, message: `corner ${corner} resizes` }).toBeGreaterThan(before)
    // Back to the size it had, so the next corner starts from the same pocket, clear of its largest size.
    await page.getByRole('button', { name: 'Undo' }).first().tap()
    await expect.poll(async () => (await pocket())!.w, { timeout: 30_000 }).toBe(before)
    await stageStill({ page })
  }
})

test('a pinch whose first finger lands on a pocket’s corner handle zooms the garment, and leaves the pocket as it was (review of #556)', async ({ page }) => {
  test.skip(process.env.VITE_FLP_TRIMS !== 'true', 'Trims are off')
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-handle-pinch' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  const pocketWidth = async () => {
    await expectSaved({ page })
    const designId = new URL(page.url()).searchParams.get('cloud')!
    return page.evaluate(async (id) => {
      const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
      const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      return ((await response.json()).head?.content?.trims?.pockets as { w: number }[] | undefined)?.[0]?.w ?? null
    }, designId)
  }

  // Enter on Add pocket puts one on the chest (a tap would wait for a tap on the garment).
  await chooseTool({ page, tool: 'Pockets & buttons' })
  await page.getByTestId('garment-trims').getByRole('button', { name: 'Add pocket' }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(pocketWidth, { timeout: 30_000 }).not.toBeNull()
  const width = (await pocketWidth())!
  const garment = page.getByRole('radio', { name: '3D view' })

  if (await garment.isVisible()) {
    await garment.tap()
  }

  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front' }).tap()
  await stageStill({ page })
  const handles = page.locator('[data-resize-handle]:visible')
  await expect.poll(() => handles.count(), { timeout: 30_000 }).toBe(4)
  const centres = () =>
    handles.evaluateAll((each) =>
      each.map((element) => {
        const rect = element.getBoundingClientRect()
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }),
    )
  // How wide the front is on screen, and where its middle is.
  const front = async () => {
    const [left, right] = [await clothPoint({ page, panel: 'front', x: 0.2, y: 0.5 }), await clothPoint({ page, panel: 'front', x: 0.8, y: 0.5 })]
    return { width: Math.abs(right!.x - left!.x), middle: (left!.x + right!.x) / 2 }
  }
  const before = await centres()
  const frontBefore = await front()

  // Finger one on the top-left handle, finger two on the cloth below right; they close in.
  // (A phone's seat is already the orbit's nearest, so the pinch zooms out.)
  const one = before[0]!
  const two = { x: before[2]!.x + 80, y: before[2]!.y + 100 }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: one.x, y: one.y, id: 1 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: one.x, y: one.y, id: 1 }, { x: two.x, y: two.y, id: 2 }] })
  for (let step = 1; step <= 12; step += 1) {
    const by = step * 4
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: one.x + by, y: one.y + by, id: 1 },
        { x: two.x - by, y: two.y - by, id: 2 },
      ],
    })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
  await stageStill({ page })

  // Zoomed out, not turned: every handle still in view and level, the front narrower on screen round the same middle.
  await expect(handles).toHaveCount(4)
  const after = await centres()
  const tilt = (at: { x: number; y: number }[]) => (at[1]!.y - at[0]!.y) / Math.max(1, at[1]!.x - at[0]!.x)
  expect(Math.abs(tilt(after) - tilt(before))).toBeLessThan(0.15)
  const frontAfter = await front()
  expect(frontAfter.width).toBeLessThan(frontBefore.width * 0.8)
  expect(Math.abs(frontAfter.middle - frontBefore.middle)).toBeLessThan(frontBefore.width * 0.25)
  // The pocket keeps its size: the handle let go without a resize.
  expect(await pocketWidth()).toBe(width)
})

test('two fingers on a selected mark on a 2D panel resize and turn it, as one undo step; with Draw they leave it and no stroke', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-panel-pinch' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })

  // A tapped graphic lands mid-front and is selected.
  await chooseTool({ page, tool: 'Graphics' })
  await page.locator('button[draggable="true"]').first().tap()
  type Mark = { x: number; y: number; scale: number; rotation: number }
  const mark = async () => {
    await expectSaved({ page })
    const designId = new URL(page.url()).searchParams.get('cloud')!
    return page.evaluate(async (id) => {
      const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
      const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      const { head } = await response.json()
      type Layer = { kind: string; x: number; y: number; scale?: number; rotation?: number }
      const image = (head.content.panels.front.layers as Layer[]).find((layer) => layer.kind === 'image')
      return image ? { x: image.x, y: image.y, scale: image.scale ?? 1, rotation: image.rotation ?? 0 } : null
    }, designId)
  }
  await expect.poll(mark, { timeout: 30_000 }).not.toBeNull()
  const before = (await mark()) as Mark

  await showPanels({ page })
  const front = panelCanvas({ page, panel: 'Front' })
  await front.scrollIntoViewIfNeeded()

  /** Two fingers on the mark: they spread apart and twist a quarter-ish turn clockwise. */
  async function pinch({ on }: { on: Mark }) {
    const box = (await front.boundingBox())!
    const cx = box.x + box.width * on.x
    const cy = box.y + box.height * (1 - on.y)
    const fingers = (spread: number, turn: number) => [
      { x: cx - spread * Math.cos(turn), y: cy - spread * Math.sin(turn), id: 1 },
      { x: cx + spread * Math.cos(turn), y: cy + spread * Math.sin(turn), id: 2 },
    ]
    const cdp = await page.context().newCDPSession(page)
    // The first finger lands, then the second, as a hand does.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(12, 0).slice(0, 1) })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...fingers(12, 0)[0]!, x: cx - 18 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(12, 0) })
    for (let step = 1; step <= 10; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(12 + step * 2.4, (step / 10) * 0.6) })
    }
    // One finger lifts, the other wanders, then lifts: nothing more happens.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: fingers(36, 0.6).slice(1) })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...fingers(36, 0.6)[1]!, x: cx + 60 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()
  }

  // With Graphics, the first finger drags the mark; the pinch puts it back where it was.
  await pinch({ on: before })
  await expect.poll(async () => (await mark())!.scale, { timeout: 30_000 }).toBeGreaterThan(before.scale * 2)
  const pinched = (await mark())!
  // Fingers turning clockwise on screen turn the mark clockwise (a positive rotation, as the artwork draws it).
  expect(pinched.rotation).toBeCloseTo(before.rotation + 0.6, 1)
  expect(pinched.x).toBeCloseTo(before.x, 3)
  expect(pinched.y).toBeCloseTo(before.y, 3)

  // The whole pinch is one undo step.
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(async () => (await mark())!.scale, { timeout: 30_000 }).toBeCloseTo(before.scale, 3)
  expect((await mark())!.rotation).toBeCloseTo(before.rotation, 3)
  await page.getByRole('button', { name: 'Redo' }).first().click()
  await expect.poll(async () => (await mark())!.scale, { timeout: 30_000 }).toBeCloseTo(pinched.scale, 3)

  // With Draw, a press always draws and picking Draw lets go of the mark
  // (beginner audit P1-6), so two fingers zoom the panel instead: the mark
  // stays put, and the first finger's stroke is dropped, leaving no line.
  await chooseTool({ page, tool: 'Draw' })
  await showPanels({ page })
  await pinch({ on: pinched })
  const afterDraw = (await mark())!
  expect(afterDraw.scale).toBeCloseTo(pinched.scale, 3)
  expect(afterDraw.rotation).toBeCloseTo(pinched.rotation, 3)
  expect(await savedStrokes({ page })).toHaveLength(0)
})

test('two fingers on a 2D panel with nothing selected zoom and pan it, and draw nothing; Fit puts it back', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'touch-panel-zoom' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Draw' })
  await showPanels({ page })
  const front = panelCanvas({ page, panel: 'Front' })
  await front.scrollIntoViewIfNeeded()
  const readout = page.getByRole('group', { name: 'Front zoom' }).getByTestId('panel-zoom')
  await expect(readout).toHaveText('100%')

  const box = (await front.boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const fingers = (spread: number, shift: number) => [
    { x: cx - spread + shift, y: cy, id: 1 },
    { x: cx + spread + shift, y: cy, id: 2 },
  ]
  const cdp = await page.context().newCDPSession(page)
  // One finger lands and starts a line, then the second: the line goes.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(20, 0).slice(0, 1) })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...fingers(20, 0)[0]!, x: cx - 30 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(20, 0) })
  for (let step = 1; step <= 10; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(20 + step * 4, step * 2) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()

  // The fingers spread to three times as far apart: 300%.
  await expect.poll(async () => Number.parseInt((await readout.textContent()) ?? '0', 10)).toBeGreaterThan(250)
  expect((await front.boundingBox())!.width).toBeGreaterThan(box.width * 2.5)
  expect(await savedStrokes({ page })).toHaveLength(0)

  // One finger zoomed in still draws, inside the panel's frame.
  const frame = (await page.locator('[data-panel-frame="front"]').boundingBox())!
  const draw = await page.context().newCDPSession(page)
  const at = (fx: number) => [{ x: frame.x + frame.width * fx, y: frame.y + frame.height * 0.5, id: 1 }]
  await draw.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.3) })
  for (let step = 1; step <= 12; step += 1) {
    await draw.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(0.3 + 0.4 * (step / 12)) })
  }
  await draw.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await draw.detach()
  await expect.poll(async () => (await savedStrokes({ page })).length, { timeout: 30_000 }).toBe(1)

  await page.getByRole('button', { name: 'Fit Front' }).tap()
  await expect(readout).toHaveText('100%')

  // On a phone, Download image rides the 3D stage in Publish; a tablet's wide layout has it in the panel.
  await openPanel({ page, name: 'Publish', tap: true })
  const downloadButton =
    page.viewportSize()!.width >= 768
      ? page.getByTestId('download-image').getByRole('button', { name: 'Download PNG' })
      : page.getByTestId('download-image-button')
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.tap()])
  expect(download.suggestedFilename()).toMatch(/^fashion-leader-.+-3d-\d{4}-\d{2}-\d{2}\.png$/)
})

test('a graphic held and dragged from the library by a finger lands where it is let go on the cloth', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-drop' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Graphics' })

  const stage = page.locator('canvas[aria-describedby="studio-scene-description"]')
  const tile = page.locator('button[draggable="true"]').first()
  await tile.scrollIntoViewIfNeeded()
  // Where the front's middle is on screen, through the canvas's own lookup.
  // The model may still be loading on a slow device: look until it's there.
  const findFront = () => stage.evaluate((node) => {
    type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
    const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt!
    const rect = node.getBoundingClientRect()
    let best: { x: number; y: number; panelX: number; panelY: number; distance: number } | null = null

    for (let row = 0; row <= 40; row += 1) {
      for (let column = 0; column <= 40; column += 1) {
        const x = rect.left + (rect.width * column) / 40
        const y = rect.top + (rect.height * row) / 40
        const point = probe(x, y)

        if (point?.panel !== 'front') {
          continue
        }

        const distance = Math.hypot(point.x - 0.5, point.y - 0.45)

        if (!best || distance < best.distance) {
          best = { x, y, panelX: point.x, panelY: point.y, distance }
        }
      }
    }

    return best
  })
  await expect.poll(async () => (await findFront())?.distance ?? 1, { timeout: 30_000 }).toBeLessThan(0.1)
  await stageStill({ page })
  const target = await findFront()
  const from = (await tile.boundingBox())!
  const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 }

  // Hold, then drag: a finger that moved before the hold would be scrolling.
  const cdp = await page.context().newCDPSession(page)
  const at = (x: number, y: number) => [{ x, y, id: 1 }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(start.x, start.y) })
  await page.waitForTimeout(500)
  await expect(page.locator('[data-graphic-ghost]')).toHaveCount(1)
  for (let step = 1; step <= 16; step += 1) {
    const t = step / 16
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: at(start.x + (target!.x - start.x) * t, start.y + (target!.y - start.y) * t),
    })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
  await expect(page.locator('[data-graphic-ghost]')).toHaveCount(0)

  const placed = async () => {
    await expectSaved({ page })
    const designId = new URL(page.url()).searchParams.get('cloud')!
    return page.evaluate(async (id) => {
      const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
      const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      const { head } = await response.json()
      type Layer = { kind: string; x: number; y: number }
      return (head.content.panels.front.layers as Layer[]).filter((layer) => layer.kind === 'image').map(({ x, y }) => ({ x, y }))
    }, designId)
  }
  await expect.poll(async () => (await placed()).length, { timeout: 30_000 }).toBe(1)
  const [mark] = await placed()
  expect(mark!.x).toBeCloseTo(target!.panelX, 1)
  expect(mark!.y).toBeCloseTo(target!.panelY, 1)
})

test('on a phone the camera views fit one row on Design, and a two-finger turn lets go of a held side', async ({ page }) => {
  // Review of #406: the views now show on the phone Design step, so they must
  // not wrap over the garment; and Draw's two-finger turn must let go of
  // Back as a one-finger drag does, instead of springing back.
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-held-turn' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Draw' })

  const camera = page.getByRole('radiogroup', { name: 'Camera' })
  await expect(camera).toBeVisible()
  const fit = await camera.evaluate((bar) => ({ height: bar.getBoundingClientRect().height, overflow: bar.scrollWidth - bar.clientWidth }))
  // One row of 44 px buttons, not two, and nothing scrolled out of sight.
  expect(fit.height).toBeLessThan(80)
  expect(fit.overflow).toBeLessThanOrEqual(0)

  await camera.getByRole('radio', { name: 'Back', exact: true }).tap()
  await expect(camera.getByRole('radio', { name: 'Back', exact: true })).toHaveAttribute('aria-checked', 'true')

  // Two fingers side by side, moved together across the garment.
  const stage = (await page.locator('canvas[aria-describedby="studio-scene-description"]').boundingBox())!
  const cx = stage.x + stage.width / 2
  const cy = stage.y + stage.height / 2
  const cdp = await page.context().newCDPSession(page)
  const fingers = (shift: number) => [
    { x: cx - 20 + shift, y: cy, id: 1 },
    { x: cx + 20 + shift, y: cy, id: 2 },
  ]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(-40) })
  for (let step = 1; step <= 10; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(-40 + step * 8) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()

  await expect(camera.getByRole('radio', { name: 'Orbit', exact: true })).toHaveAttribute('aria-checked', 'true')
  // Two fingers turn; they never draw.
  for (const panel of ['front', 'back'] as const) {
    expect(await savedStrokes({ page, panel })).toHaveLength(0)
  }
})

test('Draw on the 3D garment: choosing it on Orbit picks a view, two fingers turn, one finger draws', async ({ page }) => {
  // Client clip 2 (11 Dec): on a phone, drawing would not start on the 3D garment.
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-draw-3d' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  // A new design opens on Garment (Phase 2), which has no camera views: open Design on another tool first.
  await chooseTool({ page, tool: 'Graphics' })
  const garment = page.getByRole('radio', { name: '3D view' })

  if (await garment.isVisible()) {
    await garment.tap()
  }

  await expect(page.locator(STUDIO_STAGE)).toBeVisible()
  const camera = page.getByRole('radiogroup', { name: 'Camera' })

  // On Orbit, picking Draw turns the garment to the nearest fixed view.
  await camera.getByRole('radio', { name: 'Orbit', exact: true }).tap()
  await chooseTool({ page, tool: 'Draw' })
  await expect(camera.getByRole('radio', { name: 'Orbit', exact: true })).toHaveAttribute('aria-checked', 'false')
  // A clear line on the stage says what a finger does.
  await expect(page.locator('[data-draw-stage-note]')).toContainText('Two fingers turn the garment')
  await stageStill({ page })

  // Two fingers turn it a little.
  const stage = (await page.locator(STUDIO_STAGE).boundingBox())!
  const touch = await fingers({ page })
  const mid = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 }
  await touch.swipe([
    { from: { x: mid.x - 40, y: mid.y }, to: { x: mid.x - 10, y: mid.y } },
    { from: { x: mid.x + 20, y: mid.y }, to: { x: mid.x + 50, y: mid.y } },
  ])
  // Measure the front only once the turn has settled, or the stroke lands where it was.
  await stageStill({ page })

  // Then one finger draws on the front.
  const from = await clothPoint({ page, panel: 'front', x: 0.35, y: 0.45 })
  const to = await clothPoint({ page, panel: 'front', x: 0.65, y: 0.5 })
  expect(from, 'the front is in view').not.toBeNull()
  expect(to, 'the front is in view').not.toBeNull()
  await touch.swipe([{ from: from!, to: to! }], 16)

  await expect.poll(() => savedStrokes({ page }), { timeout: 30_000 }).toHaveLength(1)
})

type FrontLayer = { kind: string; content?: string; x: number; y: number; rotation: number }

/** The front's saved layers, once the latest change is saved. */
async function savedFrontLayers({ page }: { page: Page }): Promise<FrontLayer[]> {
  await expectSaved({ page })
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head.content.panels.front.layers
  }, new URL(page.url()).searchParams.get('cloud')!)
}

test('a word shows on the chest as it is typed, a tap moves it, and it repeats over the side in one undo step', async ({ page }) => {
  // Client clip 3 (11 Dec): text did not work on a phone. Review, 19 Dec: no Add, no mode; type, then drag or tap.
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 392, height: 850 })
  const email = newEmail({ label: 'touch-text' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  const front = () => savedFrontLayers({ page })

  // A graphic over most of the front first: the word still lands, and still takes the taps.
  await chooseTool({ page, tool: 'Graphics' })
  await page.locator('[data-graphic-tile]').first().tap()
  const size = page.getByRole('textbox', { name: 'Size, percent' })
  await size.fill('80')
  await size.press('Enter')
  await expect.poll(async () => (await front()).map((layer) => layer.kind), { timeout: 30_000 }).toEqual(['image'])

  await chooseTool({ page, tool: 'Text' })
  const tools = page.locator('[data-studio-part="tools"]')
  await expect(tools.locator('[data-place-text]')).toHaveText('Type, then drag or tap to place.')
  await expect(page.getByRole('button', { name: 'Add text', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Tap to place' })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Your text' }).fill('HELLO')
  await expect(page.getByRole('button', { name: 'Rotate handle', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect.poll(async () => (await front()).map((layer) => layer.content ?? layer.kind), { timeout: 30_000 }).toEqual(['image', 'HELLO'])
  const [graphic, chest] = (await front()) as [FrontLayer, FrontLayer]
  expect(chest.y).toBeGreaterThan(0.6)
  // One set of controls for it.
  for (const name of ['Style', 'Size', 'Colour']) {
    await expect(tools.locator('[data-option-group] > div > button > span:first-child').filter({ hasText: new RegExp(`^${name}$`) })).toHaveCount(1)
  }

  const garment = page.getByRole('radio', { name: '3D view' })

  if (await garment.isVisible()) {
    await garment.tap()
  }

  await stageStill({ page })
  const touch = await fingers({ page })
  // Below the action bar, which rides under the word.
  const spot = await clothPoint({ page, panel: 'front', x: 0.6, y: 0.25 })
  expect(spot, 'the front is in view').not.toBeNull()
  // A phone's tap slides a few pixels and rests a moment: the word goes there, over the graphic, and stays the only one.
  await touch.tap(spot!, { drift: { x: 5, y: 4 }, ms: 250 })
  await expect.poll(async () => Math.round((await front())[1]!.y * 20) / 20, { timeout: 30_000 }).toBe(0.25)
  const moved = await front()
  expect(moved.map((layer) => layer.content ?? layer.kind)).toEqual(['image', 'HELLO'])
  expect({ x: moved[0]!.x, y: moved[0]!.y }, 'the graphic under the tap stays').toEqual({ x: graphic.x, y: graphic.y })

  // Repeat over the side, and one undo.
  await page.getByRole('button', { name: 'Repeat over this side' }).tap()
  await expect(page.locator('[data-text-repeated]')).toBeVisible()
  await expect.poll(async () => (await front()).filter((layer) => layer.content === 'HELLO').length, { timeout: 30_000 }).toBeGreaterThan(3)
  await page.getByRole('button', { name: 'Undo' }).filter({ visible: true }).first().tap()
  await expect.poll(async () => (await front()).filter((layer) => layer.content === 'HELLO').length, { timeout: 30_000 }).toBe(1)

  // A second word is asked for.
  await page.getByRole('button', { name: 'Another word', exact: true }).tap()
  await expect(page.getByRole('textbox', { name: 'Your text' })).toHaveValue('')
  await page.getByRole('textbox', { name: 'Your text' }).fill('WORLD')
  await expect.poll(async () => (await front()).flatMap((layer) => layer.content ?? []).sort(), { timeout: 30_000 }).toEqual(['HELLO', 'WORLD'])
})

test('a thumb scrolls the graphics library without adding one; only a short, still tap adds', async ({ page }) => {
  // Review, 19 Dec: scrolling the library on a phone put graphics on the shirt and fought the page.
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 392, height: 850 })
  const email = newEmail({ label: 'touch-library' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Graphics' })
  const tools = page.locator('[data-studio-part="tools"]')
  const library = page.getByRole('list', { name: 'Graphics library' })
  // One scroll area: the list is as tall as what it holds.
  expect(await library.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1)
  const scrolled = () => tools.evaluate((node) => node.scrollTop)
  const sheet = (await tools.boundingBox())!
  const tile = page.locator('[data-graphic-tile]').nth(4)
  const cdp = await page.context().newCDPSession(page)
  const middle = async () => {
    await tile.scrollIntoViewIfNeeded()
    const box = (await tile.boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const layers = () => page.locator('[data-layer-control="select"], [data-layer-panel] button').count()
  const none = await layers()
  const touch = await fingers({ page })

  // Swipes on a tile and in the gutter both scroll the one page of tools.
  for (const x of [(await middle()).x, sheet.x + 14, sheet.x + sheet.width - 14]) {
    const from = await scrolled()
    await touch.swipe([{ from: { x, y: sheet.y + sheet.height - 60 }, to: { x, y: sheet.y + 60 } }], 10)
    await expect.poll(scrolled).toBeGreaterThan(from + 40)
  }

  // A finger that creeps past a tap, and a long press lifted where it began, add nothing.
  const creep = await middle()
  await touch.swipe([{ from: creep, to: { x: creep.x, y: creep.y - 13 } }], 4)
  const hold = await middle()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...hold, id: 1 }] })
  await expect(page.locator('[data-graphic-ghost]')).toBeVisible()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(page.locator('[data-graphic-ghost]')).toHaveCount(0)
  await page.waitForTimeout(400)
  expect(await layers()).toBe(none)
  expect((await savedFrontLayers({ page })).length).toBe(0)

  // Then a plain tap does.
  await touch.tap(await middle(), { ms: 80 })
  await expect.poll(async () => (await savedFrontLayers({ page })).length, { timeout: 30_000 }).toBe(1)
})

test('a printed pocket from Printed 2D shows on the garment, and one undo takes it off', async ({ page }) => {
  test.skip(process.env.VITE_FLP_TRIMS !== 'true', 'Trims are off')
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 392, height: 850 })
  const email = newEmail({ label: 'touch-printed-pocket' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expectSaved({ page })
  await openEntry({ page, id: 'sewing', tap: true })
  await expectPrintedPocket({ page, press: 'tap' })
})

test('a design of yours just published shows that its pictures are being made, then its picture, with no broken image', async ({ page }) => {
  // Review of #556: the Yours row drew the front's picture, which answers 404 until it is made.
  const email = newEmail({ label: 'touch-yours' })
  emails.push(email)
  await signIn({ page, email })
  const slug = 'fresh-design-e2e'
  let ready = false
  const own = () => ({
    slug,
    title: 'Fresh design',
    displayName: null,
    garmentId: 'tee',
    votes: 0,
    pending: 0,
    ownerHandle: null,
    publishedAt: new Date().toISOString(),
    image: `/api/flp/public/${slug}/image?seq=1`,
    listed: true,
    ready,
  })
  await page.route('**/api/flp/public/feed*', (route) => route.fulfill({ json: { designs: [], next: null, yours: [own()] } }))
  // The picture's address answers as the real one does: nothing until it is made.
  await page.route(`**/api/flp/public/${slug}/image*`, (route) =>
    ready ? route.fulfill({ path: 'public/icon-512.png', contentType: 'image/png' }) : route.fulfill({ status: 404, body: '' }),
  )

  await page.goto('/vote')
  const row = page.getByTestId('yours-row')
  await expect(row.getByRole('img', { name: 'Fresh design: pictures are being made' })).toBeVisible()
  await expect(row.getByText('Pictures are being made')).toBeVisible()
  await expect(row.locator('img')).toHaveCount(0)

  // Made: the row reads again by itself, and the picture takes the placeholder's place.
  ready = true
  const picture = row.getByRole('img', { name: 'Fresh design, front view' })
  await expect(picture).toBeVisible({ timeout: 20_000 })
  expect(await picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)
  await expect(row.locator('[data-picture-pending]')).toHaveCount(0)
})

test('an info note opens inside the screen and the tool panel, on a phone and in the wide layout (review of #556)', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'touch-infotip' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Graphics' })
  await page.locator('button[draggable="true"]').first().tap()

  // The wide layout from 768 px: its tool panel scrolls, and clipped the note at its left edge.
  for (const [width, name] of [
    [360, 'About Keep proportions'],
    [360, 'About Printed size'],
    [820, 'About Keep proportions'],
    [820, 'About Printed size'],
  ] as const) {
    await page.setViewportSize({ width, height: 760 })
    const button = page.getByRole('button', { name, exact: true })
    await button.scrollIntoViewIfNeeded()
    await button.tap()
    const note = page.locator('[data-info-tip]')
    await expect(note).toBeVisible()
    // Wholly on screen, and not cut off by the scrolling sheet it sits in.
    const box = await note.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      let clip = { left: 0, right: window.innerWidth }

      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowX !== 'visible') {
          const bounds = parent.getBoundingClientRect()
          clip = { left: Math.max(clip.left, bounds.left), right: Math.min(clip.right, bounds.right) }
        }
      }

      return { left: rect.left, right: rect.right, clip }
    })
    expect(box.left, `${name} at ${width} px`).toBeGreaterThanOrEqual(box.clip.left)
    expect(box.right, `${name} at ${width} px`).toBeLessThanOrEqual(box.clip.right)
    await button.tap()
    await expect(note).toHaveCount(0)
  }
})

test('on a phone the command search shows no key badges and no keyboard shortcuts entry', async ({ page }) => {
  // Client clip 7 (11 Dec): hide keyboard shortcuts on mobile.
  test.setTimeout(150_000)
  const email = newEmail({ label: 'touch-keys' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })

  // A phone's search is under More; a tablet's wide layout has it in the header.
  if (page.viewportSize()!.width < 640) {
    await page.getByRole('navigation', { name: 'Studio' }).getByRole('button', { name: 'More' }).tap()
  }
  await page.getByRole('button', { name: 'Search commands' }).filter({ visible: true }).first().tap()
  const palette = page.getByRole('dialog', { name: 'Commands' })
  await expect(palette.getByRole('option').first()).toBeVisible()
  await expect(palette.locator('kbd')).toHaveCount(0)
  await palette.getByRole('combobox', { name: 'Search commands' }).fill('keys')
  await expect(palette.getByRole('option', { name: /Show keyboard shortcuts/ })).toHaveCount(0)
  await expect(page.getByTestId('shortcuts-button')).toHaveCount(0)
})

/** The rail's ids for the names Next says (`STUDIO_TOOL_NAMES`). */
const TOOL_IDS: Record<string, string> = {
  'Colour & fabric': 'cloth',
  Patterns: 'patterns',
  Draw: 'draw',
  Text: 'text',
  Graphics: 'graphics',
  Upload: 'upload',
  'Sewing pattern & pockets': 'sewing',
  Publish: 'publish',
}

test.describe('the guided first run (12 Dec)', () => {
  // The client's phone: a 392 px Android.
  test.use({ viewport: { width: 392, height: 850 } })

  test('a new design is walked from Garment to Publish with the Next buttons alone', async ({ page }) => {
    test.setTimeout(150_000)
    const email = newEmail({ label: 'guided' })
    emails.push(email)
    await signIn({ page, email, hints: true })
    await createTee({ page, tool: null })
    await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=select/)

    const rail = page.getByRole('navigation', { name: 'Studio' })
    const tools = page.locator('[data-studio-part="tools"]')
    const hint = page.getByRole('complementary', { name: 'Hint' })
    const phone = page.viewportSize()!.width < 768
    // Garment first: its title says what it is for, and its tip shows in full.
    await expect(tools.locator('[data-tool-intro="garment"]')).toHaveText('Choose what you are designing and how it fits.')
    await expect(hint).toContainText('Sleeves are named as worn')
    const walked: string[] = []

    for (let step = 0; step < 10; step += 1) {
      const next = tools.getByRole('button', { name: /^Next: / })

      if ((await next.count()) === 0) {
        break
      }

      const name = (await next.textContent())!.replace(/^Next: /, '').trim()
      const id = TOOL_IDS[name]
      expect(id, name).toBeTruthy()
      await next.tap()
      walked.push(name)

      // The rail (or the phone's bar) shows the new tool as the current one, in view.
      const entry = rail.locator(`[data-rail-entry="${id}"]`).filter({ visible: true }).first()
      await expect(entry).toHaveAttribute(id === 'cloth' || id === 'publish' ? 'aria-current' : 'aria-checked', 'true')

      if (phone) {
        await expect(async () => {
          const bar = (await page.locator('[data-bar-scroller]').boundingBox())!
          const box = (await entry.boundingBox())!
          expect(box.x).toBeGreaterThanOrEqual(bar.x - 1)
          expect(box.x + box.width).toBeLessThanOrEqual(bar.x + bar.width + 1)
        }).toPass({ timeout: 5_000 })
      }

      // Said aloud, and the panel opens at its title and its one line.
      await expect(page.getByRole('status').filter({ hasText: new RegExp(`^${name}\\. `) })).toHaveCount(1)

      if (id === 'sewing') {
        await expect(page.getByTestId('garment-trims')).toBeVisible()
        await expect(page.locator('[data-tool-empty="sewing"]')).toHaveText('Nothing sewn on yet. Press Add pocket to start.')
      } else {
        await expect(page.locator(`[data-tool-intro="${id}"]`).filter({ visible: true })).toHaveCount(1)
      }

      // A blank tee: the tools that add things say what to do first.
      if (id === 'draw') {
        await expect(tools.locator('[data-tool-empty="draw"]')).toHaveText('Nothing drawn yet. Pick a colour, then draw on the garment with one finger.')
        // The tip is a finger's, in full, with no key in it.
        await expect(hint).toContainText('One finger draws on the garment. Two fingers turn it.')
        await expect(hint.getByRole('button', { name: 'More' })).toHaveCount(0)
      }

      if (id === 'text') {
        await expect(tools.locator('[data-place-text]')).toHaveText('Type, then drag or tap to place.')
      }

      if (id === 'graphics') {
        await expect(tools.locator('[data-tool-empty="graphics"]')).toHaveText('No graphics yet. Tap one below to add it.')
      }

      // No picture to hand: Upload says Next goes on.
      if (id === 'upload') {
        await expect(tools.locator('[data-tool-empty="upload"]')).toHaveText('No pictures yet. Press Upload image to choose one. No picture to hand? Press Next to go on.')
      }
    }

    // The basic entries in the bar's order, Upload included (15 Dec); the advanced ones are skipped (17 Dec).
    expect(walked).toEqual(['Colour & fabric', 'Patterns', 'Draw', 'Text', 'Graphics', 'Upload', 'Publish'])
    expect(walked.at(-1)).toBe('Publish')
    await expect(page).toHaveURL(/step=share/)
    // Publish is the last: no Next, and the publish panel is there.
    await expect(page.getByRole('button', { name: /^Next: / })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Publish' })).toBeVisible()

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})

/**
 * The 3D garment's box on the stage, as shares of the canvas's width and
 * height: the pixels that differ from the backdrop at their row's left edge,
 * with everything laid over the canvas (the Flat / 3D switch, the stage
 * notes) hidden for the shot, so only the scene is measured.
 */
async function garmentShare({ page }: { page: Page }) {
  const stage = page.locator(STUDIO_STAGE)
  await stageStill({ page })
  // The camera eases to a new framing over a few of the stage's measures (400 ms apart).
  await page.waitForTimeout(2_000)
  await stage.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
      if (element === node || element.contains(node)) continue
      const box = element.getBoundingClientRect()
      if (box.width && box.height && box.right > rect.left && box.left < rect.right && box.bottom > rect.top && box.top < rect.bottom) {
        element.dataset.shareHidden = element.style.visibility
        element.style.visibility = 'hidden'
      }
    }
  })
  const png = await stage.screenshot()
  await page.evaluate(() => {
    for (const element of document.querySelectorAll<HTMLElement>('[data-share-hidden]')) {
      element.style.visibility = element.dataset.shareHidden!
      delete element.dataset.shareHidden
    }
  })
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height)
    const at = (x: number, y: number) => (y * canvas.width + x) * 4
    const box = { left: canvas.width, right: -1, top: canvas.height, bottom: -1 }
    const RIM = 4
    for (let y = RIM; y < canvas.height - RIM; y += 1) {
      const edge = at(RIM, y)
      for (let x = RIM; x < canvas.width - RIM; x += 1) {
        const p = at(x, y)
        if (Math.abs(pixels[p]! - pixels[edge]!) + Math.abs(pixels[p + 1]! - pixels[edge + 1]!) + Math.abs(pixels[p + 2]! - pixels[edge + 2]!) > 24) {
          box.left = Math.min(box.left, x)
          box.right = Math.max(box.right, x)
          box.top = Math.min(box.top, y)
          box.bottom = Math.max(box.bottom, y)
        }
      }
    }
    return { width: (box.right - box.left + 1) / canvas.width, height: (box.bottom - box.top + 1) / canvas.height }
  }, png.toString('base64'))
}

test.describe('a short phone (13 Dec)', () => {
  // The client's 392 px Android with Chrome's address bar showing.
  test.use({ viewport: { width: 392, height: 740 } })

  test('the tee fills most of the 3D stage, the same on every design tool', async ({ page }) => {
    test.setTimeout(180_000)
    const email = newEmail({ label: 'touch-stage-fill' })
    emails.push(email)
    await signIn({ page, email })
    await createTee({ page, tool: null })
    await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=select/)
    await expectSaved({ page })

    const tools = page.getByRole('radiogroup', { name: 'Tools' })
    const names = ['Draw', 'Text', 'Graphics', 'Upload', 'Sewing pattern & pockets, advanced']
    const shares: Record<string, { width: number; height: number }> = {}

    for (const name of names) {
      const entry = tools.getByRole('radio', { name, exact: true })
      // Pockets & buttons only where trims are on.
      if ((await entry.count()) === 0) continue
      await entry.tap()
      await expect(entry).toHaveAttribute('aria-checked', 'true')
      shares[name] = await garmentShare({ page })
    }

    await test.info().attach('garment share of the stage', { body: JSON.stringify(shares, null, 2), contentType: 'application/json' })
    const draw = shares.Draw!
    // Framed by its outline under the Flat / 3D switch: on master (a 249 px
    // stage, framed by its box) it was 52% of the height and 21% of the width.
    expect(draw.height, 'the tee fills most of the stage').toBeGreaterThan(0.65)
    expect(draw.width).toBeGreaterThan(0.28)

    for (const [name, share] of Object.entries(shares)) {
      expect(Math.abs(share.height - draw.height), `${name}: the same size as on Draw`).toBeLessThan(0.02)
      expect(Math.abs(share.width - draw.width), `${name}: the same size as on Draw`).toBeLessThan(0.02)
    }
  })
})

// Client, 19 Dec, on a 392 px phone: the print vanished from the 3D garment
// after a colour, fabric or Surface change (`print-survives.ts`).
test('the print stays on the 3D garment through colour, fabric, every Surface and the Draw step', async ({ page }) => {
  test.setTimeout(240_000)
  await printSurvivesEveryChange({ page, emails, pattern: false })
})

test('the print stays on the 3D garment of a Pattern-mode design through the same changes', async ({ page }) => {
  test.setTimeout(300_000)
  await printSurvivesEveryChange({ page, emails, pattern: true })
})

// Client, 17 Dec, on a phone: fabrics looked alike, and chiffon wasn't see-through (`cloth-look.ts`).
test('chiffon lets the background through and cotton does not', async ({ page }) => {
  test.setTimeout(240_000)
  await chiffonIsSeeThrough({ page, emails })
})

test('Surfaces differ with the whole garment in view, and no button puts the fabric’s own colour back', async ({ page }) => {
  test.setTimeout(180_000)
  await surfacesDiffer({ page, emails })
})

test('a print still shows on sheer and glossy cloth, and under another Surface', async ({ page }) => {
  test.setTimeout(240_000)
  await printShowsOnSheerCloth({ page, emails })
})

/** Where the middle of the stage lands on the garment: which side, and where on it. */
async function stageCentrePoint({ page }: { page: Page }) {
  return page.locator(STUDIO_STAGE).evaluate((node) => {
    type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
    const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt
    const rect = node.getBoundingClientRect()
    return probe?.(rect.left + rect.width / 2, rect.top + rect.height * 0.45) ?? null
  })
}

/** One finger dragged across the middle of the 3D stage, and whether the garment turned. */
async function oneFingerTurns({ page }: { page: Page }) {
  await stageStill({ page })
  const before = await stageCentrePoint({ page })
  expect(before, 'the garment is under the middle of the stage').not.toBeNull()
  const stage = (await page.locator(STUDIO_STAGE).boundingBox())!
  const y = stage.y + stage.height * 0.45
  await (await fingers({ page })).swipe([{ from: { x: stage.x + stage.width * 0.3, y }, to: { x: stage.x + stage.width * 0.7, y } }], 16)
  // The turn eases out for a while on a slow machine: wait for it to have moved, not to stop.
  const moved = async () => {
    const after = await stageCentrePoint({ page })
    return before!.panel !== after?.panel || Math.abs(before!.x - after.x) > 0.05
  }
  return expect
    .poll(moved, { timeout: 10_000, intervals: [250, 500] })
    .toBe(true)
    .then(() => true, () => false)
}

// Client, 19 Dec: with Draw remembered from an earlier visit, one finger never
// turned the garment on the Garment step, nor in Draw with Rotate view on.
// In Draw itself one finger still draws and two fingers turn (11 Dec).
// Two tests, each ending on its turn: the garment coasts after one, and on a
// slow runner whatever followed (a second turn, a screenshot) waited on it (20 Dec).
async function newTeeInDraw({ page }: { page: Page }) {
  const email = newEmail({ label: 'touch-one-finger-turn' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Draw' })
  await expect(page).toHaveURL(/step=design/)
}

test('one finger turns the garment on the Garment step with Draw remembered', async ({ page }) => {
  test.setTimeout(150_000)
  await newTeeInDraw({ page })

  // To Garment: Draw is still the remembered tool.
  await openPanel({ page, name: 'Garment', tap: true })
  await expect(page).toHaveURL(/step=select/)
  await expect(page.locator(STUDIO_STAGE)).toBeVisible()
  expect(await oneFingerTurns({ page }), 'one finger turns the garment on Garment').toBe(true)
})

test('one finger turns the garment in Draw with Rotate view on, and draws nothing', async ({ page }) => {
  test.setTimeout(150_000)
  await newTeeInDraw({ page })
  const garment = page.getByRole('radio', { name: '3D view' })

  if (await garment.isVisible()) {
    await garment.tap()
  }

  await page.getByRole('button', { name: 'Rotate view' }).tap()
  await expect(page.getByRole('button', { name: 'Rotate view' })).toHaveAttribute('aria-pressed', 'true')
  expect(await oneFingerTurns({ page }), 'one finger turns the garment with Rotate view on').toBe(true)
  expect(await savedStrokes({ page })).toHaveLength(0)
})

// The client review of 17 Dec: the Garment step on the client's phone was a
// gallery over the garment, and the pattern pieces could not be scrolled past.
test.describe('the simpler Garment and Sewing steps on a phone (17 Dec)', () => {
  test.use({ viewport: { width: 392, height: 850 } })

  test('a tile opens a draft on its own garment’s card, with the gallery behind Change garment', async ({ page }) => {
    test.skip(page.viewportSize()!.width >= 768, 'A tablet keeps the gallery')
    test.setTimeout(150_000)
    const email = newEmail({ label: 'touch-garment-card' })
    emails.push(email)
    await signIn({ page, email })
    await page.getByRole('link', { name: 'Create a design' }).tap()
    await page.locator('[data-garment-tile="hoodie"]').tap()
    await expect(page).toHaveURL(/\/create\?.*garment=hoodie/)

    const card = page.getByTestId('garment-chosen').filter({ visible: true })
    const gallery = page.getByRole('navigation', { name: 'Garment gallery' })
    await expect(card).toContainText(/hoodie/i, { timeout: 30_000 })
    await expect(gallery).toHaveCount(0)

    // Changed from the gallery that Change garment opens, which closes on the pick.
    await card.getByRole('button', { name: 'Change garment' }).tap()
    await expect(gallery).toBeVisible()
    await gallery.getByRole('button', { name: /^Tee/ }).tap()
    await expect(gallery).toHaveCount(0)
    await expect(card).toContainText('tee')
    expect(await cloudDesignCount({ page })).toBe(0)

    // The first change makes it a design, once; then the garment is settled.
    await saveDraft({ page })
    expect(await cloudDesignCount({ page })).toBe(1)
    await openPanel({ page, name: 'Garment', tap: true })
    await expect(card).toContainText('This design is a tee.')
    await expect(card.getByRole('button', { name: 'Change garment' })).toHaveCount(0)
    await expect(gallery).toHaveCount(0)
  })

  test('the pattern pieces open closed, leave room to scroll past, and Done closes them; a pocket goes on either way', async ({ page }) => {
    test.skip(process.env.VITE_FLP_TRIMS !== 'true', 'Trims are off')
    test.setTimeout(240_000)
    const email = newEmail({ label: 'touch-sewing' })
    emails.push(email)
    await signIn({ page, email })
    await createTee({ page, tool: 'Sewing pattern & pockets' })
    await expect(page.getByTestId('pattern-editor')).toHaveCount(0)
    await openPatternPieces({ page })

    const sheet = page.getByTestId('pattern-sheet')
    await sheet.scrollIntoViewIfNeeded()
    const size = page.viewportSize()!
    const box = (await sheet.boundingBox())!
    const pieces = (await page.getByTestId('edit-pattern-pieces').boundingBox())!

    if (size.width < 768) {
      // Page on both sides of it to put a finger on, and never more than about a third of the screen tall.
      expect(box.x - pieces.x).toBeGreaterThanOrEqual(24)
      expect(pieces.x + pieces.width - (box.x + box.width)).toBeGreaterThanOrEqual(24)
      expect(box.height).toBeLessThanOrEqual(size.height * 0.4)
    }

    await page.getByTestId('pattern-done').tap()
    await expect(page.getByTestId('pattern-editor')).toHaveCount(0)
    await page.getByTestId('pattern-trims-panel').getByRole('button', { name: 'Add pocket' }).tap()
    await expect(page.locator('[data-pattern-trim="pocket1"]')).toBeVisible()
    await expect(page.getByTestId('pattern-trims-issues')).toHaveCount(0)
    await expectSaved({ page })
  })
})

// Client, 19 Dec: a zip jacket's flat sides were plain rectangles. In Pattern mode every side was one.
for (const { garment, pattern } of [
  { garment: 'tee', pattern: false },
  { garment: 'tee', pattern: true },
  { garment: 'coat', pattern: false },
  { garment: 'coat', pattern: true },
]) {
  const what = `${garment}${pattern ? ' in Pattern mode' : ''}`

  test(`flat sides are the garment's shape: ${what}`, async ({ page }) => {
    test.setTimeout(180_000)

    if (pattern) {
      const email = newEmail({ label: 'flat-shapes' })
      emails.push(email)
      await signIn({ page, email })
    }

    await startDesign({ page, garment })

    if (pattern) {
      await turnOnPattern({ page })
    }

    await chooseTool({ page, tool: 'Draw' })
    await expectEverySideShaped({ page, garment: what })

    if (process.env.FLAT_SHAPES_EVIDENCE) {
      await page.screenshot({ path: `${process.env.FLAT_SHAPES_EVIDENCE}/${garment}${pattern ? '-pattern' : ''}-touch-${page.viewportSize()!.width}.png` })
    }
  })
}

for (const pattern of [false, true]) {
  test(`flat sides are the garment's shape: a saved zip jacket on its first version${pattern ? ' in Pattern mode' : ''}`, { tag: '@dev-server' }, async ({ page }) => {
    test.setTimeout(240_000)
    const email = newEmail({ label: 'flat-shapes-v1' })
    emails.push(email)
    await signIn({ page, email })
    await expectFirstZipJacketShaped({ page, pattern })
  })
}

test('a tap on the back of the 3D garment brings the back forward in the flat view', async ({ page }) => {
  test.setTimeout(180_000)
  await startDesign({ page, garment: 'tee' })
  await chooseTool({ page, tool: 'Draw' })
  const spot = await backInView({ page })
  await page.touchscreen.tap(spot.x, spot.y)
  await showPanels({ page })
  await expect(panelCanvas({ page, panel: 'Back' })).toHaveAttribute('aria-label', /active/)
})
