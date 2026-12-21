import { type Page, expect, test } from '@playwright/test'

import { openPatternPieces } from './garment-step'
import { createTee, deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Pattern build (2D-to-3D roadmap steps 2–4): in the Pattern editor, draw a
 * new piece with the pen, sew it to the tee's front hem with ease, see it
 * drape, place it on the body and nudge it, and find it all saved. Then the
 * pen by touch on a phone.
 *
 * Each drape's time (the edit to "Draped") is attached to the test as an
 * annotation, so a run reports them (the PR quotes them).
 */

// Behind a flag the collaborator decides on: these run only against a build
// with `VITE_FLP_PATTERN_BUILD=true`, which the `all` flag profile (the
// default, playwright.config.ts) sets.
test.skip(
  process.env.VITE_FLP_PATTERN_BUILD !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all',
  'Pattern build is off: set VITE_FLP_PATTERN_BUILD=true or E2E_FLAGS=all',
)

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type SavedPattern = {
  pieces: Array<{ id: string; label: string; panel: string; fabric?: string; place: { anchor: string; offset: number[]; rot: number }; outline?: Array<{ id: string; x: number; y: number; hi?: number[] }> }>
  seams: Array<{ id: string; kind: string; ease?: number; chain?: unknown[]; a: { piece: string }; b: { piece: string; from: string; to: string } }>
}

async function savedPattern({ page }: { page: Page }): Promise<SavedPattern> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head?.content?.pattern ?? null
  }, designId)
}

const drapeState = (page: Page) => page.getByTestId('pattern-drape-state')

/** Waits for the drape an edit started, and how long it took (ms). */
async function timedDrape({ page, runsBefore }: { page: Page; runsBefore: number }) {
  const started = Date.now()
  await expect(drapeState(page)).not.toHaveAttribute('data-runs', String(runsBefore), { timeout: 30_000 })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
  return Date.now() - started
}

/** With PATTERN_BUILD_SHOTS set, saves a screenshot for the PR under notes/pattern-build/. */
async function shot({ page, name }: { page: Page; name: string }) {
  if (process.env.PATTERN_BUILD_SHOTS) {
    await page.screenshot({ path: `../../notes/pattern-build/${name}.png`, scale: 'css' })
  }
}

const runs = async (page: Page) => Number(await drapeState(page).getAttribute('data-runs'))

/** Where a pen-pad point (millimetres, y up) is on screen. */
async function padAt({ page, x, y }: { page: Page; x: number; y: number }) {
  const box = (await page.getByTestId('pattern-pen').locator('svg').boundingBox())!
  // The pad's viewBox is −20…920 mm both ways, y down.
  const scale = box.width / 940
  return { x: box.x + (x + 20) * scale, y: box.y + (900 - y + 20) * scale }
}

async function openPattern({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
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
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  return editor
}

test('draw a piece, sew it to the front with ease, drape it, place it on the body and find it saved', async ({ page }) => {
  test.setTimeout(300_000)
  const editor = await openPattern({ page, label: 'pattern-build' })
  const build = page.getByTestId('pattern-build')

  // 1. The pen: a 60 × 20 cm panel, its top right corner pulled into a curve, closed on its first point.
  await build.getByRole('button', { name: 'Draw a piece' }).click()
  await expect(build.getByRole('button', { name: 'Draw a piece' })).toHaveAttribute('aria-pressed', 'true')
  const pad = page.getByTestId('pattern-pen').locator('svg')
  await pad.scrollIntoViewIfNeeded()

  for (const [x, y] of [
    [150, 300],
    [750, 300],
  ]) {
    const at = await padAt({ page, x: x!, y: y! })
    await page.mouse.click(at.x, at.y)
  }

  // A drag pulls the third point's handles out: a curve.
  const corner = await padAt({ page, x: 750, y: 500 })
  await page.mouse.move(corner.x, corner.y)
  await page.mouse.down()
  await page.mouse.move(corner.x, corner.y - 20, { steps: 4 })
  await page.mouse.up()
  // The fourth by keyboard: the crosshair starts mid-pad (450, 450), so 30 cm left and 5 up.
  await pad.focus()

  for (let k = 0; k < 6; k += 1) {
    await page.keyboard.press('Shift+ArrowLeft')
  }

  await page.keyboard.press('Shift+ArrowUp')
  await page.keyboard.press('Enter')
  await expect(pad).toHaveAttribute('data-points', '4')
  const first = await padAt({ page, x: 150, y: 300 })
  await page.mouse.click(first.x, first.y)
  await expect(pad).toHaveAttribute('data-closed', 'true')
  await expect(page.getByTestId('pattern-pen-issues')).toHaveCount(0)

  let before = await runs(page)
  await build.getByRole('button', { name: 'Add piece' }).click()
  await expect(editor.locator('[data-piece="piece1"]')).toBeVisible()
  const addDrapeMs = await timedDrape({ page, runsBefore: before })
  await expectSaved({ page })

  let saved = await savedPattern({ page })
  const piece = saved.pieces.find((entry) => entry.id === 'piece1')!
  expect(piece.label).toBe('Piece 1')
  expect(piece.panel).toBe(saved.pieces.find((entry) => entry.id === 'front')!.panel)
  expect(piece.outline).toHaveLength(4)
  expect(piece.outline!.some((point) => point.hi)).toBe(true)

  // 2. Sew its top edge (p3 → p4) to the front's hem: one by click, the other by keyboard.
  await build.getByRole('button', { name: 'Sew edges' }).click()
  await editor.locator('[data-edge="piece1:2"]').focus()
  await page.keyboard.press('Enter')
  await expect(editor.locator('[data-picked="first"]')).toHaveCount(1)
  const hem = editor.locator('[data-edge="front:0"]')
  await hem.focus()
  await page.keyboard.press('Enter')
  await expect(editor.locator('[data-picked="second"]')).toHaveCount(1)

  const lengths = page.getByTestId('pattern-sew-lengths')
  await expect(lengths).toContainText('Piece 1')
  await expect(lengths).toContainText('Front')
  const firstMm = Number(await lengths.getAttribute('data-first'))
  const secondMm = Number(await lengths.getAttribute('data-second'))
  expect(firstMm).toBeGreaterThan(secondMm + 50)
  await expect(page.getByTestId('pattern-sew-difference')).toContainText('gathered')

  // Without ease the seam is refused, with the reason; with it, it sews.
  await page.locator('input[name="seam-ease"]').fill('0')
  await build.getByRole('button', { name: 'Sew', exact: true }).click()
  await expect(page.getByTestId('pattern-issues')).toContainText('Add ease to gather the longer side')
  await build.getByRole('button', { name: 'Use the difference' }).click()
  await expect(page.locator('input[name="seam-ease"]')).toHaveValue(String(firstMm - secondMm))
  before = await runs(page)
  await build.getByRole('button', { name: 'Sew', exact: true }).click()
  await expect(editor.locator('[data-edge="piece1:2"]')).toHaveAttribute('aria-label', /sewn to Front/)
  const sewDrapeMs = await timedDrape({ page, runsBefore: before })
  await shot({ page, name: 'desktop-sewn' })
  await expectSaved({ page })

  saved = await savedPattern({ page })
  const seam = saved.seams.at(-1)!
  expect(seam).toMatchObject({ kind: 'ease', ease: firstMm - secondMm, a: { piece: 'piece1' }, b: { piece: 'front' } })
  // A first seam slides the loose piece to its partner: its top now starts at the hem.
  expect(saved.pieces.find((entry) => entry.id === 'piece1')!.place.offset[1]).toBeLessThan(-600)

  // 3. Place it: drag its chip onto the left arm, then turn and nudge it by keyboard.
  await build.getByRole('button', { name: 'Place on body' }).click()
  const place = page.getByTestId('pattern-place')
  await expect(place.locator('select[name="place-piece"]')).toHaveValue('piece1')
  const chip = page.getByTestId('pattern-place-chip')
  const arm = place.locator('[data-zone="arm-left"]')
  // Named as it reads, like its siblings (Front, Back, Hips), not shown as "L arm" (WCAG 2.5.3).
  await expect(place.getByRole('button', { name: 'Left arm', exact: true })).toHaveCount(1)
  await expect(arm).toHaveAccessibleName('Left arm')
  expect((await arm.textContent())?.trim()).toBe('Left arm')
  // Both ends of the drag on screen before either is measured.
  await arm.evaluate((node) => node.scrollIntoView({ block: 'center' }))
  await expect(chip).toBeInViewport({ ratio: 1 })
  await expect(arm).toBeInViewport({ ratio: 1 })
  const from = (await chip.boundingBox())!
  const to = (await arm.boundingBox())!
  before = await runs(page)
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect(arm).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('pattern-place-now')).toHaveText(/^Left arm/)
  const placeDrapeMs = await timedDrape({ page, runsBefore: before })

  // Nudges settle into one step: out 2 cm, turned 10°.
  before = await runs(page)
  await page.getByTestId('pattern-place-nudge').focus()
  await page.keyboard.press('PageUp')
  await page.keyboard.press('PageUp')
  await page.keyboard.press(']')
  await page.keyboard.press(']')
  await expect(page.getByTestId('pattern-place-now')).toHaveText('Left arm, 0.0 across, +3.0 up, +3.2 out (cm), turned 10°')
  const nudgeDrapeMs = await timedDrape({ page, runsBefore: before })
  await shot({ page, name: 'desktop-placed' })
  expect(await runs(page)).toBe(before + 1)
  await expectSaved({ page })

  saved = await savedPattern({ page })
  expect(saved.pieces.find((entry) => entry.id === 'piece1')!.place).toMatchObject({ anchor: 'arm-left', offset: [0, 30, 32], rot: 10 })

  // Removing the seam leaves the piece loose again.
  await build.getByRole('button', { name: 'Sew edges' }).click()
  await page.getByTestId('pattern-seams').locator('summary').click()
  before = await runs(page)
  await page.getByRole('button', { name: `Remove seam ${seam.id}` }).click()
  await expect(editor.locator('[data-edge="piece1:2"]')).toHaveAttribute('aria-label', /open$/)
  await timedDrape({ page, runsBefore: before })

  test.info().annotations.push({ type: 'drape-ms', description: JSON.stringify({ addDrapeMs, sewDrapeMs, placeDrapeMs, nudgeDrapeMs }) })
})

test('a collar in cloth: rib, then shirt, sewn round the neckline and draped with the tee', async ({ page }) => {
  test.setTimeout(240_000)
  await openPattern({ page, label: 'pattern-build-collar' })
  const collar = page.getByTestId('pattern-cloth-collar')
  const times: Record<string, number> = {}

  for (const style of ['Rib', 'Shirt'] as const) {
    await collar.scrollIntoViewIfNeeded()
    const before = await runs(page)
    await collar.getByRole('button', { name: `${style} collar` }).click()
    await expect(collar).toContainText(`${style} collar (cloth)`)
    times[style.toLowerCase()] = await timedDrape({ page, runsBefore: before })
    await expect(page.getByTestId('pattern-issues')).toHaveCount(0)
    await expectSaved({ page })

    const saved = await savedPattern({ page })
    const seam = saved.seams.find((entry) => entry.a.piece === 'collar')!
    expect(seam.chain).toHaveLength(2)
    expect(saved.pieces.find((entry) => entry.id === 'collar')).toMatchObject({ label: `${style} collar`, place: { anchor: 'neck' } })
    await shot({ page, name: `collar-${style.toLowerCase()}` })

    if (style === 'Rib') {
      // Without it the pattern is the tee's own again, whose drape is kept: no new run.
      await collar.getByRole('button', { name: 'Remove collar' }).click()
      await expect(collar.getByRole('button', { name: 'Shirt collar' })).toBeVisible()
      await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
    }
  }

  test.info().annotations.push({ type: 'drape-ms', description: JSON.stringify({ collar: times }) })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })

  test('draw a piece with the pen by touch, add it and sew it on', async ({ page }) => {
    test.setTimeout(360_000)
    const editor = await openPattern({ page, label: 'pattern-build-phone' })
    // Drape timings on a slow phone: PATTERN_BUILD_CPU_THROTTLE=4 slows the page 4× (Chromium only).
    const throttle = Number(process.env.PATTERN_BUILD_CPU_THROTTLE ?? '1')

    if (throttle > 1) {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle })
    }

    const build = page.getByTestId('pattern-build')
    await build.getByRole('button', { name: 'Draw a piece' }).scrollIntoViewIfNeeded()
    await build.getByRole('button', { name: 'Draw a piece' }).tap()
    const pad = page.getByTestId('pattern-pen').locator('svg')
    await pad.scrollIntoViewIfNeeded()
    const box = (await pad.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(375)

    for (const [x, y] of [
      [200, 200],
      [700, 200],
      [600, 700],
      [300, 700],
      [200, 200],
    ]) {
      const at = await padAt({ page, x: x!, y: y! })
      await page.touchscreen.tap(at.x, at.y)
    }

    await expect(pad).toHaveAttribute('data-closed', 'true')
    let before = await runs(page)
    await build.getByRole('button', { name: 'Add piece' }).tap()
    await expect(editor.locator('[data-piece="piece1"]')).toHaveCount(1)
    const phoneAddDrapeMs = await timedDrape({ page, runsBefore: before })

    // Sew its top (p3 → p4, the 30 cm edge) to the front hem, eased.
    await build.getByRole('button', { name: 'Sew edges' }).tap()
    await editor.locator('[data-edge="piece1:2"]').focus()
    await page.keyboard.press('Enter')
    await editor.locator('[data-edge="front:0"]').focus()
    await page.keyboard.press('Enter')
    await build.getByRole('button', { name: 'Use the difference' }).tap()
    before = await runs(page)
    await build.getByRole('button', { name: 'Sew', exact: true }).tap()
    const phoneSewDrapeMs = await timedDrape({ page, runsBefore: before })
    await expect(page.getByTestId('pattern-issues')).toHaveCount(0)
    await shot({ page, name: `phone-sewn${throttle > 1 ? `-${throttle}x` : ''}` })
    test.info().annotations.push({ type: 'drape-ms', description: JSON.stringify({ throttle, phoneAddDrapeMs, phoneSewDrapeMs }) })
  })
})
