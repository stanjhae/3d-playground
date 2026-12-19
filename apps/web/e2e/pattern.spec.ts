import { type Page, expect, test } from '@playwright/test'

import { createGarment } from './blank-design'
import { openPatternPieces } from './garment-step'
import { chooseTool, confirmBlankPublish, createTee, deleteAccounts, expectNoCspViolations, expectSaved, newEmail, signIn, watchCsp } from './helpers'

/**
 * Pattern, Workflow 1: turn it on, reshape a piece, open a slit, cut a hole, see it drape and save, publish it
 * (which stores the draped mesh), and reload without draping again.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function savedPattern({ page }: { page: Page }) {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const content = (await response.json()).head?.content
    return { pattern: content?.pattern ?? null, shape: content?.shape ?? null }
  }, designId)
}

const drapeState = (page: Page) => page.getByTestId('pattern-drape-state')

test('reshape the pattern, slit it, cut a hole in it, drape it, publish it, and reload without draping', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'pattern' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })

  // On: the editor replaces the shape sliders, and the tee drapes.
  const editor = await openPatternPieces({ page })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })

  // Expanded, the pieces fill most of the screen: the tools scroll beside
  // them and never squeeze the sheet away (it measured 0 px on beta, 10 Dec).
  await editor.getByRole('button', { name: 'Expand' }).click()
  await expect(editor).toHaveAttribute('data-expanded', 'true')
  const sheet = page.getByTestId('pattern-sheet')
  await expect.poll(async () => (await sheet.boundingBox())?.height ?? 0).toBeGreaterThan(300)
  // The front piece is drawn large, not a thumbnail.
  await expect.poll(async () => (await page.locator('[data-piece-fill="front"]').boundingBox())?.height ?? 0).toBeGreaterThan(150)
  await test.info().attach('expanded editor', { body: await page.screenshot(), contentType: 'image/png' })
  await editor.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByTestId('pattern-editor')).toHaveAttribute('data-expanded', 'false')

  // Deepen the neckline from the keyboard: 10 mm a press, each its own step.
  const neck = editor.locator('[data-point="front:neckC"]')
  await neck.focus()
  await page.keyboard.press('Shift+ArrowDown')
  await page.keyboard.press('Shift+ArrowDown')
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expectSaved({ page })

  const saved = await savedPattern({ page })
  expect(saved.shape).toBeNull()
  const front = (saved.pattern as { pieces: Array<{ id: string; outline: Array<{ id: string; y: number }> }> }).pieces.find((piece) => piece.id === 'front')!
  expect(front.outline.find((point) => point.id === 'neckC')!.y).toBe(590 - 20)

  // An unsewable drag is refused with a reason, and nothing is saved.
  const hem = editor.locator('[data-point="front:hemR"]')
  await hem.focus()

  for (let press = 0; press < 3; press += 1) {
    await page.keyboard.press('Shift+ArrowDown')
  }

  await expect(page.getByTestId('pattern-issues')).toContainText('seam')

  // A slit, from the keyboard: focus the side seam's edge, S for its length, then add it.
  await editor.locator('[data-edge="front:1"]').focus()
  const tools = page.getByTestId('pattern-edge-tools')
  await expect(tools).toContainText('sewn to Back (seam sideL)')
  await page.keyboard.press('s')
  const slitLength = tools.getByRole('slider', { name: /Slit length/ })
  await expect(slitLength).toBeFocused()
  await slitLength.fill('250')
  await tools.getByRole('button', { name: 'Add slit here' }).click()
  await expect(tools.getByRole('button', { name: 'Update slit' })).toBeVisible()
  await expect(tools.locator('[data-slit-value]')).toHaveText('25.0 cm')
  await expect(editor.locator('[data-point="front:sideL-slit-a"]')).toBeVisible()
  // The open stretch below it is drawn dashed: a free edge, no seam.
  await expect(editor.locator('[data-edge="front:1"]')).toHaveAttribute('aria-label', 'Front, edge hemR to sideL-slit-a, open')
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expectSaved({ page })
  const slit = (await savedPattern({ page })).pattern as {
    pieces: Array<{ id: string; outline: Array<{ id: string; y: number }> }>
    seams: Array<{ id: string; a: { from: string }; b: { to: string } }>
  }
  expect(slit.seams.find((seam) => seam.id === 'sideL')).toMatchObject({ a: { from: 'sideL-slit-a' }, b: { to: 'sideL-slit-b' } })
  // The side seam is straight up from the hem: 25 cm along it is 250 mm up.
  expect(slit.pieces.find((piece) => piece.id === 'front')!.outline.find((point) => point.id === 'sideL-slit-a')!.y).toBe(250)
  await test.info().attach('draped slit', { body: await page.screenshot(), contentType: 'image/png' })

  // A cut-out, from the keyboard: C on a point goes to its piece's cut-out tools.
  await editor.locator('[data-point="back:hemL"]').focus()
  await page.keyboard.press('c')
  const cutout = page.getByTestId('pattern-cutout-tools')
  await expect(cutout).toContainText('Cut-out on Back')
  const shapeSelect = cutout.getByRole('combobox', { name: 'Shape' })
  await expect(shapeSelect).toBeFocused()
  await shapeSelect.selectOption('circle')
  await cutout.getByRole('spinbutton', { name: 'Across, mm' }).fill('120')
  await cutout.getByRole('button', { name: 'Add cut-out' }).click()
  const hole = editor.locator('[data-hole="back:0"]')
  await expect(hole).toBeFocused()
  await expect(page.getByTestId('pattern-hole-tools')).toContainText('Back, cut-out 1, 12.0 by 12.0 cm')
  // Arrow keys move the whole cut-out; each move re-drapes and saves.
  await page.keyboard.press('Shift+ArrowUp')
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expectSaved({ page })
  const holed = (await savedPattern({ page })).pattern as { pieces: Array<{ id: string; holes?: Array<Array<{ id: string; y: number }>> }> }
  const backHoles = holed.pieces.find((piece) => piece.id === 'back')!.holes!
  expect(backHoles).toHaveLength(1)
  expect(backHoles[0]![0]!.id).toBe('cut0-0')
  expect(holed.pieces.find((piece) => piece.id === 'front')!.holes).toBeUndefined()
  await test.info().attach('draped cut-out', { body: await page.screenshot(), contentType: 'image/png' })

  // Publishing stores the draped mesh, then the views.
  const designId = new URL(page.url()).searchParams.get('cloud')!
  await page.goto(`/create?cloud=${designId}&step=share`)
  await expectSaved({ page })
  await page.getByRole('button', { name: 'Publish…' }).click()
  // Reshaped but unprinted: still blank artwork, so it takes the deliberate tick.
  await confirmBlankPublish({ page })
  await page.getByRole('button', { name: 'Confirm publish' }).click()
  await expect(page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })).toBeVisible({ timeout: 120_000 })

  // A reload loads the stored drape: nothing is simulated.
  await page.goto(`/create?cloud=${designId}&step=select`)
  await expectSaved({ page })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expect(drapeState(page)).toHaveAttribute('data-runs', '0')
})

test('an AI suggestion is previewed, then applied as one undoable edit', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'pattern-ai' })
  emails.push(email)
  // Claude is mocked here: nothing goes to Anthropic.
  let asked: { prompt?: string; template?: unknown } = {}
  await page.route('**/api/flp/ai/sketch', async (route) => {
    asked = route.request().postDataJSON()
    await route.fulfill({ json: { ops: [{ op: 'lengthen', mm: 120 }, { op: 'sleeve', side: 'left', mm: 200 }], notes: 'Longer body and a long left sleeve.' } })
  })

  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })
  await openPatternPieces({ page })
  await expectSaved({ page })
  await expect.poll(async () => (await savedPattern({ page })).pattern !== null).toBe(true)

  await page.getByRole('button', { name: 'AI suggestion (beta)' }).click()
  const assist = page.getByTestId('ai-assist')
  await assist.getByLabel('Describe it (optional)').fill('A long tee with one long sleeve')
  await assist.getByRole('button', { name: 'Suggest' }).click()
  await expect(assist.getByRole('status')).toContainText('Longer body and a long left sleeve.')
  expect(asked.prompt).toBe('A long tee with one long sleeve')
  expect(asked.template).toEqual({ id: 'tee-crew-short', version: 7 })

  // Previewed, not saved yet.
  expect((await savedPattern({ page })).pattern.pieces[0].outline[0].y).toBe(0)

  await assist.getByRole('button', { name: 'Apply' }).click()
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expectSaved({ page })
  const saved = (await savedPattern({ page })).pattern as { pieces: Array<{ id: string; mirrorOf?: string; outline: Array<{ id: string; y: number }> }> }
  expect(saved.pieces.find((piece) => piece.id === 'front')!.outline.find((point) => point.id === 'hemL')!.y).toBe(-120)
  // The left sleeve was parted from its mirror and lengthened alone.
  expect(saved.pieces.find((piece) => piece.id === 'sleeveL')!.mirrorOf).toBeUndefined()

  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expectSaved({ page })
  expect((await savedPattern({ page })).pattern.pieces[0].outline[0].y).toBe(0)
})

test('a typed edge length moves its end point, re-drapes and saves; quick edits read in mm', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'pattern-length' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })
  const editor = await openPatternPieces({ page })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  // At rest a quick edit reads as no change, in millimetres.
  await expect(page.locator('[data-quick-value]').first()).toHaveText('+0 mm')

  // The front hem, hemL to hemR: type a new length and press Enter.
  await editor.locator('[data-edge="front:0"]').focus()
  const tools = page.getByTestId('pattern-edge-tools')
  const length = tools.getByRole('spinbutton', { name: 'Length, mm' })
  const before = Number(await tools.locator('[data-edge-length]').getAttribute('data-edge-length'))
  expect(before).toBeGreaterThan(400)
  await length.fill(String(Math.round(before) + 20))
  await length.press('Enter')
  await expect(tools.locator('[data-edge-length]')).toHaveAttribute('data-edge-length', String(Math.round(before) + 20))
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expectSaved({ page })
  const saved = (await savedPattern({ page })).pattern as { pieces: Array<{ id: string; outline: Array<{ id: string; x: number; y: number }> }> }
  const front = saved.pieces.find((piece) => piece.id === 'front')!.outline
  const [hemL, hemR] = ['hemL', 'hemR'].map((id) => front.find((point) => point.id === id)!)
  expect(Math.hypot(hemR!.x - hemL!.x, hemR!.y - hemL!.y)).toBeCloseTo(Math.round(before) + 20, 0)
})

test('picking a fabric re-drapes the pattern in it and saves it on the pieces', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'pattern-fabric' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })
  await page.getByRole('switch', { name: 'Pattern', exact: true }).click()
  await expect(page.getByTestId('pattern-editor')).toBeVisible({ timeout: 30_000 })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expectSaved({ page })
  const runs = Number(await drapeState(page).getAttribute('data-runs'))

  const fabric = page.getByTestId('pattern-fabric')
  await fabric.getByRole('button', { name: 'Chiffon' }).click()
  await expect(fabric.getByRole('button', { name: 'Chiffon' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('pattern-cut-from')).toHaveAttribute('data-fabric', 'chiffon')
  // The pattern's hash moved, so it drapes again.
  await expect.poll(async () => Number(await drapeState(page).getAttribute('data-runs')), { timeout: 30_000 }).toBeGreaterThan(runs)
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expectSaved({ page })

  const saved = (await savedPattern({ page })).pattern as { pieces: Array<{ id: string; fabric?: string }> }
  expect(saved.pieces.length).toBeGreaterThan(0)

  for (const piece of saved.pieces) {
    expect(piece.fabric).toBe('chiffon')
  }
})

test('trousers start as shorts from a length preset, which drapes and saves', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'shorts' })
  emails.push(email)
  await signIn({ page, email })
  await createGarment({ page, garment: 'trousers' })
  await expectSaved({ page })

  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })
  const editor = await openPatternPieces({ page })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })

  await editor.getByRole('group', { name: 'Start from' }).getByRole('button', { name: 'Shorts' }).click()
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expectSaved({ page })

  // The same pieces, cut above the knee: 420 mm from hem to waist, not 900.
  const saved = await savedPattern({ page })
  const front = (saved.pattern as { pieces: Array<{ id: string; outline: Array<{ id: string; y: number }> }> }).pieces.find((piece) => piece.id === 'trouserFront')!
  expect(front.outline.find((point) => point.id === 'waistR')!.y).toBe(420)
})

test('the gown has no pattern pieces to edit, and the coat says they are simplified before rebuilding', async ({ page, context }) => {
  test.setTimeout(180_000)
  const violations = await watchCsp({ context })
  const email = newEmail({ label: 'pattern-fit' })
  emails.push(email)
  await signIn({ page, email })
  const pieces = page.getByTestId('edit-pattern-pieces')

  // The gown's pieces sew an A-line, not its own halter column: nothing to open, and its sliders stay.
  await createGarment({ page, garment: 'gown' })
  await expect(page.getByTestId('shape-rail')).toBeVisible()
  await chooseTool({ page, tool: 'Sewing pattern & pockets' })
  await expect(pieces).toContainText('This garment has no pattern pieces to edit yet.')
  await expect(pieces.getByRole('button')).toHaveCount(0)

  // The coat's pieces are simpler than its model: it says so, and asks first, in the studio's own dialog.
  await createGarment({ page, garment: 'coat' })
  await chooseTool({ page, tool: 'Sewing pattern & pockets' })
  const open = pieces.getByRole('button', { name: 'Edit pattern pieces' })
  const ask = page.getByRole('dialog', { name: 'Edit the pattern pieces?' })
  await open.click()
  await expect(ask).toContainText('simplified pieces')
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(ask).toHaveCount(0)
  await expect(page.getByTestId('pattern-editor')).toHaveCount(0)

  await openPatternPieces({ page })

  // Its usual shape comes back from here, once confirmed.
  await pieces.getByRole('button', { name: 'Go back to the usual shape' }).click()
  await page.getByRole('dialog', { name: 'Go back to the usual shape?' }).getByRole('button', { name: 'Go back' }).click()
  await expect(page.getByTestId('pattern-editor')).toHaveCount(0)
  await expect(pieces.getByRole('button', { name: 'Go back to the usual shape' })).toHaveCount(0)
  expectNoCspViolations({ violations })
})
