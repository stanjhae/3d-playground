import { randomUUID } from 'node:crypto'

import { type Locator, type Page, expect, test } from '@playwright/test'

import { type CanonicalDocument, createEmptyCanonicalDocument } from '../src/lib/canonical-document'
import { FIGURE } from '../src/lib/sketch/figure'
import { deleteAccounts, expectSaved, newEmail, openEntry, openPanel, signIn, startDesign } from './helpers'

/**
 * Edit sketch, reworked after the client's test on a Samsung phone and a
 * laptop (18 Dec), on a touch phone (`chromium-touch`) and on desktop:
 * - the method is chosen first, from a row of buttons, before the drawing
 *   takes a touch; each shows its one sentence and its gesture, once;
 * - the highlighted method is what a touch does: a finished stroke moves
 *   it to Points and says so once; a drawing reopens on Points;
 * - a T-shirt drawn long stays a T-shirt, changed in place;
 * - a sketch that leaves the garment, on a design with prints, asks first;
 * - the step bar's Edit sketch is the same editor, in its panel.
 */

const emails: string[] = []
const SHOTS = process.env.SKETCH_SHOTS

test.skip(
  process.env.VITE_FLP_SKETCH !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all',
  'Edit sketch is off: set VITE_FLP_SKETCH=true or E2E_FLAGS=all',
)

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function shot(page: Page, name: string) {
  if (SHOTS) {
    // The buttons' colours settled, not halfway.
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize()!.width}.png` })
  }
}

/** Screen positions of sketch millimetres on the drawing surface. */
async function onSurface(surface: Locator, points: readonly [number, number][]) {
  return surface.evaluate(
    (node, { points, height }) => {
      const svg = node as SVGSVGElement
      const matrix = svg.getScreenCTM()!
      return points.map(([x, y]) => {
        const at = new DOMPoint(x, height - y).matrixTransform(matrix)
        return { x: at.x, y: at.y }
      })
    },
    { points, height: FIGURE.height },
  )
}

/** The right half of a tee, as a finger would draw it, sampled every few millimetres. */
const TEE_STROKE: readonly [number, number][] = [
  [0, 1392],
  [52, 1428],
  [86, 1480],
  [232, 1418],
  [336, 1240],
  [262, 1172],
  [240, 1212],
  [246, 1000],
  [252, 790],
  [0, 790],
]

async function drawStroke(page: Page, surface: Locator) {
  const dense: [number, number][] = []

  for (let i = 0; i < TEE_STROKE.length - 1; i += 1) {
    const [ax, ay] = TEE_STROKE[i]!
    const [bx, by] = TEE_STROKE[i + 1]!

    for (let t = 0; t < 1; t += 0.125) {
      dense.push([ax + (bx - ax) * t, ay + (by - ay) * t])
    }
  }

  dense.push(TEE_STROKE[TEE_STROKE.length - 1]!)
  const screen = await onSurface(surface, dense)
  await page.mouse.move(screen[0]!.x, screen[0]!.y)
  await page.mouse.down()

  for (const point of screen.slice(1)) {
    await page.mouse.move(point.x, point.y)
  }

  await page.mouse.up()
}

const method = (studio: Locator, name: string) => studio.getByRole('tab', { name, exact: true })

test('the method comes first; a stroke becomes points and the highlight follows; the drawing reopens on Points', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'sketch-editor' })
  emails.push(email)
  await signIn({ page, email })

  await page.getByTestId('draw-garment-open').first().click()
  const studio = page.getByTestId('sketch-studio')
  await expect(studio.getByRole('heading', { name: 'Edit sketch' })).toBeVisible()
  const editor = studio.getByTestId('sketch-editor')

  // Nothing chosen: no method highlighted, and the drawing waits for a choice.
  await expect(editor).toHaveAttribute('data-method', '')
  await expect(studio.getByTestId('sketch-method-prompt')).toBeVisible()
  await expect(studio.getByTestId('sketch-choose-first')).toBeVisible()
  await expect(studio.getByRole('tab', { selected: true })).toHaveCount(0)
  await shot(page, 'edit-sketch-choose-first')

  const surface = studio.getByTestId('sketch-surface')
  const middle = (await onSurface(surface, [[150, 1100]]))[0]!
  await page.mouse.click(middle.x, middle.y)
  await expect(studio.locator('[data-sketch-point]')).toHaveCount(0)

  // Every method button is a finger's size.
  for (const tab of await studio.getByRole('tab').all()) {
    const box = (await tab.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
  }

  // Draw: highlighted, one sentence, and its gesture plays the first time.
  await method(studio, 'Draw').click()
  await expect(method(studio, 'Draw')).toHaveAttribute('aria-selected', 'true')
  await expect(studio.getByTestId('sketch-method-sentence')).toContainText('in one stroke')
  await expect(studio.getByTestId('sketch-method-loop')).toHaveAttribute('data-gesture', 'stroke')
  await expect(studio.getByTestId('sketch-choose-first')).toHaveCount(0)
  await shot(page, 'edit-sketch-draw-chosen')

  // "?" hides and replays it.
  await studio.getByTestId('sketch-method-help').click()
  await expect(studio.getByTestId('sketch-method-loop')).toHaveCount(0)
  await studio.getByTestId('sketch-method-help').click()
  await expect(studio.getByTestId('sketch-method-loop')).toBeVisible()

  // A stroke, lifted, is points: the highlight moves to Points and says so once.
  await drawStroke(page, surface)
  await expect.poll(() => studio.locator('[data-sketch-point]').count()).toBeGreaterThan(4)
  await expect(method(studio, 'Points')).toHaveAttribute('aria-selected', 'true')
  await expect(editor).toHaveAttribute('data-method', 'points')
  await expect(studio.getByTestId('sketch-note')).toContainText('Your line is now points')
  await shot(page, 'edit-sketch-after-stroke')

  // Close and open again: the drawing comes back on Points, and its touches move points.
  await studio.getByRole('button', { name: 'Close' }).click()
  await expect(studio).toHaveCount(0)
  await page.getByTestId('draw-garment-open').first().click()
  const again = page.getByTestId('sketch-studio')
  await expect(again.getByTestId('sketch-editor')).toHaveAttribute('data-method', 'points')
  await expect(method(again, 'Points')).toHaveAttribute('aria-selected', 'true')
  await expect(again.getByTestId('sketch-choose-first')).toHaveCount(0)

  // An example is points to edit too, whichever method was on.
  await method(again, 'Draw').click()
  await again.getByRole('button', { name: 'Boxy tee' }).click()
  await expect(method(again, 'Points')).toHaveAttribute('aria-selected', 'true')
})

test('with reduced motion asked for, the gesture shows still', async ({ page }) => {
  test.setTimeout(90_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const email = newEmail({ label: 'sketch-still' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByTestId('draw-garment-open').first().click()
  const studio = page.getByTestId('sketch-studio')
  await method(studio, 'Points').click()
  await expect(studio.getByTestId('sketch-method-loop')).toHaveAttribute('data-motion', 'off')
  await expect(studio.getByTestId('sketch-method-loop')).toHaveAttribute('data-gesture', 'drag')
})

/** A T-shirt design with words on its front, made through the API and opened. */
async function printedTee({ page }: { page: Page }) {
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)
  const content: CanonicalDocument = createEmptyCanonicalDocument({ templateId: 'tee-crew-short' })
  content.panels.front = {
    layers: [{ id: 'words', kind: 'text', visible: true, opacity: 1, content: 'KEEP ME', face: 'display', color: '#c4a15a', x: 0.5, y: 0.3, scale: 0.2, rotation: 0 }],
  } as CanonicalDocument['panels'][string]
  const response = await page.request.post('/api/flp/designs', {
    headers: { Authorization: `Bearer ${token}` },
    data: { mutationKey: randomUUID(), title: 'Printed tee', content },
  })
  expect(response.status()).toBe(201)
  const { designId } = (await response.json()) as { designId: string }
  await page.goto(`/create?cloud=${designId}&step=select`)
  await expect(page.getByText('Opening your design…')).toHaveCount(0, { timeout: 60_000 })
  return { designId }
}

/** The same, at the Garment step's sketch: the dialog. */
async function tShirtWithPrint({ page }: { page: Page }) {
  const { designId } = await printedTee({ page })
  await openPanel({ page, name: 'Garment' })
  const change = page.getByRole('button', { name: /^Change the shape/ })

  if (await change.isVisible()) {
    await change.click()
  }

  await page.getByTestId('sketch-entry').getByRole('button', { name: /sketch/ }).click()
  const studio = page.getByTestId('sketch-studio')
  await expect(studio).toBeVisible()
  return { designId, studio }
}

async function saved({ page, designId }: { page: Page; designId: string }) {
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head?.content as CanonicalDocument
  }, designId)
}

test('a T-shirt drawn long stays a T-shirt, changed in place with its print', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'sketch-long-tee' })
  emails.push(email)
  await signIn({ page, email })
  const { designId, studio } = await tShirtWithPrint({ page })

  // Its outline, drawn back from the pattern, opens on Points.
  await expect(studio.getByTestId('sketch-editor')).toHaveAttribute('data-method', 'points')
  await studio.getByRole('button', { name: 'Boxy tee' }).click()
  await expect(studio.getByTestId('sketch-family')).toHaveText('A top with sleeves')

  // The hem, corner and middle, down 20 cm: past mid-thigh, where a new sketch would be a dress.
  for (const index of [8, 9]) {
    await studio.locator(`[data-sketch-point="${index}"]`).focus()

    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press('Shift+ArrowDown')
    }
  }

  await expect(studio.getByTestId('sketch-family')).toHaveText('A top with sleeves')
  await expect(studio.getByTestId('sketch-new-design')).toHaveCount(0)
  await shot(page, 'edit-sketch-long-tee')
  await studio.getByRole('button', { name: 'Make it 3D' }).click()
  await expect(studio).toHaveCount(0)
  // Same design, no new one.
  expect(new URL(page.url()).searchParams.get('cloud')).toBe(designId)
  await expectSaved({ page })

  const content = await saved({ page, designId })
  expect(content.template.id).toBe('tee-crew-short')
  expect(content.panels.front!.layers.map((layer) => layer.id)).toEqual(['words'])
  const ys = content.pattern!.pieces.find((piece) => piece.id === 'front')!.outline!.map((point) => point.y)
  expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(800)
})

test('a sketch the T-shirt can’t become, on a design with a print, asks before leaving; a copy carries the print', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'sketch-guard' })
  emails.push(email)
  await signIn({ page, email })
  const { designId, studio } = await tShirtWithPrint({ page })

  await studio.getByRole('button', { name: 'Flared skirt' }).click()
  await expect(studio.getByTestId('sketch-family')).toHaveText('A skirt')
  await studio.getByRole('button', { name: 'Make it 3D' }).click()

  // Asked, not navigated.
  const guard = studio.getByTestId('sketch-late-edit-guard')
  await expect(guard).toBeVisible()
  await expect(guard).toContainText('a print on it')
  await expect(page).toHaveURL(new RegExp(`cloud=${designId}`))
  await shot(page, 'edit-sketch-late-edit-guard')

  // Back to the sketch keeps everything; asking again, a copy.
  await guard.getByRole('button', { name: 'Back to the sketch' }).click()
  await expect(guard).toHaveCount(0)
  await studio.getByRole('button', { name: 'Make it 3D' }).click()
  await guard.getByRole('button', { name: /^Work on a copy/ }).click()
  await expect(page).not.toHaveURL(new RegExp(`cloud=${designId}`), { timeout: 30_000 })
  const copyId = new URL(page.url()).searchParams.get('cloud')!
  await expectSaved({ page })

  const copy = await saved({ page, designId: copyId })
  expect(copy.template.id).toBe('dress')
  expect(copy.panels.front!.layers.map((layer) => layer.id)).toEqual(['words'])
  // The design it came from is as it was.
  const original = await saved({ page, designId })
  expect(original.template.id).toBe('tee-crew-short')
  expect(original.panels.front!.layers.map((layer) => layer.id)).toEqual(['words'])
})

/** The step's editor, in its panel: no dialog over the studio. */
async function openStep({ page }: { page: Page }) {
  await openEntry({ page, id: 'sketch' })
  const editor = page.locator('[data-step-slot="sketch"]').getByTestId('sketch-editor')
  await expect(editor).toHaveAttribute('data-layout', 'panel')
  await expect(page.getByTestId('sketch-studio')).toHaveCount(0)
  return editor
}

async function expectLiveMethod({ editor, name, id }: { editor: Locator; name: string; id: string }) {
  await expect(editor).toHaveAttribute('data-method', id)
  await expect(editor.getByRole('tab', { selected: true })).toHaveText(name)
}

test('the step bar’s Edit sketch is the editor itself: methods in view, kept on leaving, made in place', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'sketch-step' })
  emails.push(email)
  await signIn({ page, email })
  await startDesign({ page, garment: 'tee' })
  const editor = await openStep({ page })

  // The methods are on screen without a scroll, and the tee's own outline is on Points.
  for (const tab of await editor.getByRole('tab').all()) {
    await expect(tab).toBeInViewport({ ratio: 1 })
    expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }

  await expectLiveMethod({ editor, name: 'Points', id: 'points' })
  await expect(editor.getByTestId('sketch-family')).toHaveText('A top with sleeves')
  await shot(page, 'edit-sketch-step-open')

  // What is highlighted is what a touch does: on Draw a stroke draws, and hands over to Points.
  await editor.getByRole('button', { name: 'Clear' }).click()
  await method(editor, 'Draw').click()
  await expectLiveMethod({ editor, name: 'Draw', id: 'digital' })
  const surface = editor.getByTestId('sketch-surface')
  await surface.evaluate((node) => node.scrollIntoView({ block: 'end' }))
  await drawStroke(page, surface)
  await expect.poll(() => editor.locator('[data-sketch-point]').count()).toBeGreaterThan(4)
  await expectLiveMethod({ editor, name: 'Points', id: 'points' })
  await shot(page, 'edit-sketch-step-after-stroke')

  // On Points the same finger moves a point, and adds none.
  await editor.getByRole('button', { name: 'Boxy tee' }).click()
  const points = editor.locator('[data-sketch-point]')
  const before = await points.count()
  const hem = points.nth(8)
  await hem.scrollIntoViewIfNeeded()
  const at = (await hem.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2 + 12, { steps: 4 })
  await page.mouse.up()
  await expect(points).toHaveCount(before)
  const path = () => surface.locator('path').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('d')).join('|'))
  const moved = await path()

  // Off to Text and back: the drawing and its undo steps are as they were.
  await openEntry({ page, id: 'text' })
  await expect(editor).toHaveCount(0)
  await openStep({ page })
  await expectLiveMethod({ editor, name: 'Points', id: 'points' })
  expect(await path()).toBe(moved)
  await editor.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await path()).not.toBe(moved)
  await editor.getByRole('button', { name: 'Redo', exact: true }).click()
  expect(await path()).toBe(moved)

  // Made in place: the draft becomes a design (its first change), and the step stays as it was.
  await editor.getByRole('button', { name: 'Make it 3D' }).click()
  await expect(editor.getByTestId('sketch-made')).toContainText('cut from this sketch')
  await expect(page).toHaveURL(/cloud=/, { timeout: 30_000 })
  await expectSaved({ page })
  expect(await path()).toBe(moved)
  await expect(editor.getByTestId('sketch-made')).toBeVisible()
  await shot(page, 'edit-sketch-step-made')
  const designId = new URL(page.url()).searchParams.get('cloud')!
  const content = await saved({ page, designId })
  expect(content.template.id).toBe('tee-crew-short')
  expect(content.pattern).toBeTruthy()

  // Undo from the keyboard, the drawing in hand, is the drawing's: the garment keeps its cut.
  await points.nth(8).focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(path).not.toBe(moved)
  await expectSaved({ page })
  expect((await saved({ page, designId })).pattern).toEqual(content.pattern)
})

test('in the step too, a sketch the printed T-shirt can’t become asks first, and leaving loses nothing', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'sketch-step-guard' })
  emails.push(email)
  await signIn({ page, email })
  const { designId } = await printedTee({ page })
  const editor = await openStep({ page })
  await editor.getByRole('button', { name: 'Flared skirt' }).click()
  await editor.getByRole('button', { name: 'Make it 3D' }).click()
  const guard = editor.getByTestId('sketch-late-edit-guard')
  await expect(guard).toContainText('a print on it')
  await guard.scrollIntoViewIfNeeded()
  await shot(page, 'edit-sketch-step-guard')

  // Away with the question open: nothing was decided, and the drawing and the print are still there.
  await openEntry({ page, id: 'text' })
  await openStep({ page })
  await expect(editor.getByTestId('sketch-family')).toHaveText('A skirt')
  const still = await saved({ page, designId })
  expect(still.template.id).toBe('tee-crew-short')
  expect(still.panels.front!.layers.map((layer) => layer.id)).toEqual(['words'])

  // A reload keeps the drawing too.
  await page.reload()
  await expect(page.getByText('Opening your design…')).toHaveCount(0, { timeout: 60_000 })
  await openStep({ page })
  await expect(editor.getByTestId('sketch-family')).toHaveText('A skirt')

  await editor.getByRole('button', { name: 'Make it 3D' }).click()
  await guard.getByRole('button', { name: /^Keep prints where they are/ }).click()
  await expect(page).not.toHaveURL(new RegExp(`cloud=${designId}`), { timeout: 30_000 })
  const original = await saved({ page, designId })
  expect(original.template.id).toBe('tee-crew-short')
  expect(original.panels.front!.layers.map((layer) => layer.id)).toEqual(['words'])
})
