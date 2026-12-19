import { expect, type Locator, type Page, test } from '@playwright/test'

import { chooseTool, clothPoint, createTee, deleteAccounts, expectSaved, newEmail, publishWithPlaceholders, signIn, stageStill, STUDIO_STAGE } from './helpers'

/**
 * More trims (client feedback, 15 Dec: "next in line") in the studio's
 * Pockets & buttons tool: a sewn-on patch (shape, words), rivets and snaps
 * (metal finish, size), and ribbed cuffs and hem band, on a ready-made tee
 * and a drawn one. Each is added (a tap on the garment, a click on a flat
 * side, or the keyboard), moved, resized, saved and brought back by a
 * reload; the bands also show on the share page. As the other trims
 * specs, the 3D check reads the counts `GarmentTrims` reports from the
 * meshes it built, and the saved document is read back from the API.
 */

test.skip(process.env.VITE_FLP_TRIMS !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all', 'Trims are off: set VITE_FLP_TRIMS=true or E2E_FLAGS=all')

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type SavedTrims = {
  pockets?: { id: string; x: number; y: number; w: number; h: number; style?: string; shape?: string; text?: string; color?: string }[]
  buttons?: { id: string; size: number; color: string; style?: string }[]
  cuffs?: { height: number; color?: string }
  hem?: { height: number; color?: string }
}

async function savedTrims({ page }: { page: Page }): Promise<SavedTrims> {
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head?.content?.trims ?? {}
  }, designId)
}

/** A new tee open in the Pockets & buttons tool, measured on its model. */
async function openTee({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: 'Pockets & buttons' })
  const panel = page.getByTestId('garment-trims')
  await expect(panel).toBeVisible()
  await expect(page.getByTestId('garment-trims-state')).toHaveText('No trims yet.')
  return panel
}

/** Opens one of the panel's groups ("trims.patch") if it is closed. */
async function openGroup({ page, id }: { page: Page; id: string }) {
  const toggle = page.locator(`[data-option-group="${id}"] button[aria-expanded]`).first()

  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click()
  }
}

const state = (page: Page) => page.getByTestId('garment-trims-state')
const trim = (page: Page, id: string) => page.locator(`[data-garment-trim="${id}"]`)
const handles = (page: Page) => page.locator('[data-resize-handle]:visible')

/** The front's flat side, on screen. */
async function frontSide({ page }: { page: Page }) {
  const canvas = page.locator('canvas[aria-label^="Design panel "][aria-label*="ront"]').first()

  if (!(await canvas.isVisible())) {
    const show = page.getByRole('button', { name: 'Flat 2D sides', pressed: false })
    if (await show.isVisible()) await show.click()
  }

  await expect(canvas).toBeVisible()
  return canvas
}

async function centre(locator: Locator) {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function drag({ page, from, to }: { page: Page; from: { x: number; y: number }; to: { x: number; y: number } }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let step = 1; step <= 10; step += 1) await page.mouse.move(from.x + ((to.x - from.x) * step) / 10, from.y + ((to.y - from.y) * step) / 10)
  await page.mouse.up()
}

test('a patch: tapped onto the 3D garment, made round with words, moved on its side, resized by a 3D corner, saved and reloaded', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'A laptop pointer')
  test.setTimeout(240_000)
  const panel = await openTee({ page, label: 'trims-patch' })
  await openGroup({ page, id: 'trims.patch' })
  const add = panel.locator('[data-trim-add="patch"]')
  const box = (await add.boundingBox())!
  expect(Math.round(box.height)).toBeGreaterThanOrEqual(44)

  // Add patch, then a click on the 3D garment's chest: it goes there.
  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front' }).click()
  await stageStill({ page })
  await add.click()
  const chest = (await clothPoint({ page, panel: 'front', x: 0.62, y: 0.62 }))!
  expect(chest).not.toBeNull()
  await page.mouse.click(chest.x, chest.y)
  await expect(state(page)).toHaveAttribute('data-patches', '1', { timeout: 30_000 })
  const placed = (await savedTrims({ page })).pockets![0]!
  expect(placed).toMatchObject({ id: 'patch-1', style: 'patch', w: 80, h: 80 })
  expect(placed.x).toBeGreaterThan(0.5)

  // Picked: round, with words, in navy.
  const fields = page.getByTestId('patch-fields')
  await expect(fields).toBeVisible()
  await fields.getByRole('radio', { name: 'Circle' }).click()
  await fields.locator('input[name="patch-words"]').fill('FLV')
  await fields.locator('input[name="patch-words"]').press('Enter')
  await fields.getByRole('button', { name: 'Patch colour #1f2a44' }).click()
  await expect(state(page)).toHaveAttribute('data-patch-art', '1', { timeout: 30_000 })
  await expect.poll(async () => (await savedTrims({ page })).pockets![0]).toMatchObject({ shape: 'circle', text: 'FLV', color: '#1f2a44' })
  await expect(trim(page, 'patch-1')).toHaveAttribute('aria-label', /^Patch 1 on Front, circle, 8\.0 cm across, stitched all round, with “FLV”/)
  await expect(trim(page, 'patch-1')).toHaveAttribute('data-trim-kind', 'patch')

  // Dragged down its flat side: one move.
  await frontSide({ page })
  const from = await centre(trim(page, 'patch-1'))
  await drag({ page, from, to: { x: from.x, y: from.y + 40 } })
  await expect.poll(async () => (await savedTrims({ page })).pockets![0]!.y, { timeout: 30_000 }).toBeLessThan(placed.y - 0.02)

  // Its corner handle on the 3D garment, from the front with the sides put away, dragged out from its middle: larger, and still round.
  const hide = page.getByRole('button', { name: 'Flat 2D sides', pressed: true })
  if (await hide.isVisible()) await hide.click()
  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front' }).click()
  await stageStill({ page })
  await expect.poll(() => handles(page).count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
  const corners = await handles(page).evaluateAll((each) => each.map((element) => element.getBoundingClientRect()).map((rect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, w: rect.width })))
  expect(Math.round(corners[0]!.w)).toBeGreaterThanOrEqual(44)
  const middle = corners.reduce((sum, at) => ({ x: sum.x + at.x / corners.length, y: sum.y + at.y / corners.length }), { x: 0, y: 0 })
  const out = Math.hypot(corners[0]!.x - middle.x, corners[0]!.y - middle.y)
  await drag({ page, from: corners[0]!, to: { x: corners[0]!.x + ((corners[0]!.x - middle.x) / out) * 60, y: corners[0]!.y + ((corners[0]!.y - middle.y) / out) * 60 } })
  await expect.poll(async () => (await savedTrims({ page })).pockets![0]!.w, { timeout: 30_000 }).toBeGreaterThan(90)
  const grown = (await savedTrims({ page })).pockets![0]!
  expect(grown.h).toBe(grown.w)

  // A reload brings it back as it was.
  await page.reload()
  await chooseTool({ page, tool: 'Pockets & buttons' })
  await expect(state(page)).toHaveAttribute('data-patches', '1', { timeout: 60_000 })
  await expect(state(page)).toHaveAttribute('data-patch-art', '1')
  expect((await savedTrims({ page })).pockets![0]).toEqual(grown)
})

test('rivets and snaps: added from the keyboard and on a side, in a metal finish, sized in their own ranges, saved and reloaded', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'A laptop pointer')
  test.setTimeout(240_000)
  const panel = await openTee({ page, label: 'trims-studs' })
  await openGroup({ page, id: 'trims.stud' })

  // A rivet from the keyboard: on the front, focused.
  await panel.locator('[data-trim-add="rivet"]').focus()
  await page.keyboard.press('Enter')
  await expect(trim(page, 'rivet-1')).toBeFocused()
  await expect(trim(page, 'rivet-1')).toHaveAttribute('data-trim-kind', 'rivet')
  await expect(state(page)).toHaveAttribute('data-rivets', '1', { timeout: 30_000 })
  const studs = page.getByTestId('stud-fields')
  await studs.getByRole('button', { name: 'Brass finish', exact: true }).click()
  // Asked for 3 cm: a rivet is at most 14 mm.
  await studs.locator('input[name="stud-size"]').fill('30')
  await studs.locator('input[name="stud-size"]').press('Enter')
  await expect.poll(async () => (await savedTrims({ page })).buttons?.[0]).toMatchObject({ style: 'rivet', color: '#b08d3c', size: 14 })
  await expect(trim(page, 'rivet-1')).toHaveAttribute('aria-label', /^Rivet 1 on Front, 1\.4 cm across, brass/)

  // A snap: Add snap, then a click on the front's flat side; + makes it larger.
  const side = (await frontSide({ page }).then((canvas) => canvas.boundingBox()))!
  await panel.locator('[data-trim-add="snap"]').click()
  await page.mouse.click(side.x + side.width * 0.5, side.y + side.height * 0.45)
  await expect(trim(page, 'snap-1')).toHaveAttribute('data-trim-kind', 'snap', { timeout: 30_000 })
  await expect(state(page)).toHaveAttribute('data-snaps', '1', { timeout: 30_000 })
  await trim(page, 'snap-1').focus()
  await page.keyboard.press('+')
  await expect.poll(async () => (await savedTrims({ page })).buttons?.find((each) => each.id === 'snap-1')?.size).toBe(15)
  await page.getByTestId('stud-fields').getByRole('button', { name: 'Gunmetal finish', exact: true }).click()
  // Every finish is a finger's width on a touch screen, a 32 px dot by a mouse.
  const dot = (await page.getByTestId('stud-fields').getByRole('button', { name: 'Gunmetal finish', exact: true }).boundingBox())!
  expect(Math.round(dot.width)).toBeGreaterThanOrEqual(32)
  const saved = await savedTrims({ page })
  expect(saved.buttons).toEqual([
    expect.objectContaining({ id: 'rivet-1', style: 'rivet', color: '#b08d3c', size: 14 }),
    expect.objectContaining({ id: 'snap-1', style: 'snap', color: '#4a4b4f', size: 15 }),
  ])
  await expect(state(page)).toHaveAttribute('data-buttons', '2')

  await page.reload()
  await chooseTool({ page, tool: 'Pockets & buttons' })
  await expect(state(page)).toHaveAttribute('data-rivets', '1', { timeout: 60_000 })
  await expect(state(page)).toHaveAttribute('data-snaps', '1')
  expect((await savedTrims({ page })).buttons).toEqual(saved.buttons)
})

test('ribbed cuffs and hem band on a tee: on, deeper, in their own colour, saved, and worn on the share page', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'A laptop pointer')
  test.setTimeout(240_000)
  await openTee({ page, label: 'trims-bands' })
  await openGroup({ page, id: 'trims.bands' })
  const bands = page.getByTestId('band-fields')
  const cuffs = bands.getByRole('switch', { name: 'Ribbed cuffs' })
  expect(Math.round((await cuffs.boundingBox())!.height)).toBeGreaterThanOrEqual(44)
  await cuffs.click()
  await expect(cuffs).toHaveAttribute('aria-checked', 'true')
  await expect(state(page)).toHaveAttribute('data-cuffs', '2', { timeout: 30_000 })
  await bands.getByRole('switch', { name: 'Ribbed hem band' }).click()
  await expect(state(page)).toHaveAttribute('data-hem', 'true', { timeout: 30_000 })
  await bands.locator('input[name="hem-height"]').fill('80')
  await bands.locator('input[name="hem-height"]').press('Enter')
  await bands.locator('input[name="cuffs-colour"]').fill('#1f2a44')
  await bands.locator('input[name="hem-colour"]').fill('#1f2a44')
  await expect.poll(async () => savedTrims({ page }), { timeout: 30_000 }).toEqual({ cuffs: { height: 60, color: '#1f2a44' }, hem: { height: 80, color: '#1f2a44' } })
  // A tee has no refusal for either.
  await expect(page.getByTestId('cuffs-refusal')).toHaveCount(0)
  await expect(page.getByTestId('hem-refusal')).toHaveCount(0)

  await page.reload()
  await chooseTool({ page, tool: 'Pockets & buttons' })
  await expect(state(page)).toHaveAttribute('data-cuffs', '2', { timeout: 60_000 })
  await expect(state(page)).toHaveAttribute('data-hem', 'true')

  // Published, the share page's tee wears navy bands: dark blue at the hem and the sleeve ends.
  const slug = await publishWithPlaceholders({ page })
  await page.goto(`/s/${slug}`)
  const stage = page.locator('canvas').first()
  await expect(stage).toBeVisible({ timeout: 60_000 })
  await expect
    .poll(
      async () => {
        const picture = (await stage.screenshot()).toString('base64')
        return page.evaluate(async (data) => {
          const image = new Image()
          image.src = `data:image/png;base64,${data}`
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const context = canvas.getContext('2d')!
          context.drawImage(image, 0, 0)
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
          let navy = 0
          for (let at = 0; at < pixels.length; at += 4) navy += pixels[at + 2]! > pixels[at]! + 18 && pixels[at + 2]! < 140 && pixels[at]! < 70 ? 1 : 0
          return navy / (pixels.length / 4)
        }, picture)
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0.004)
})

// Close-ups for the PR (docs/evidence/more-trims-2026-12-15/): `TRIMS_EVIDENCE=1` only.
test('evidence: each new trim close up on a tee, from the front and three-quarters', async ({ browser }, testInfo) => {
  test.skip(!process.env.TRIMS_EVIDENCE || testInfo.project.name !== 'chromium', 'writes docs/evidence pictures on request')
  test.setTimeout(300_000)
  const context = await browser.newContext({ viewport: { width: 1900, height: 1300 }, deviceScaleFactor: 3 })
  const page = await context.newPage()
  await openTee({ page, label: 'trims-evidence' })

  // Every new trim at once, through the studio's own edits (each one an undo step, as a click would make).
  await page.evaluate(async () => {
    const { useEditorStore } = await import('/src/lib/editor-store.ts')
    const { placeTrimEdit } = await import('/src/lib/trims/garment-trims.ts')
    const { useGarmentTrimView } = await import('/src/lib/trims/trim-view.ts')
    const scale = useGarmentTrimView.getState().scales.front!
    const run = (edit: unknown) => {
      const result = useEditorStore.getState().editGarmentTrims({ edit: edit as never })
      if (!result.ok) throw new Error(result.reason)
    }
    const place = (kind: 'patch' | 'rivet' | 'snap', id: string, x: number, y: number) => run(placeTrimEdit({ kind, id, panel: 'front', x, y, scale, garmentId: 'tee' }))
    place('patch', 'patch-1', 0.68, 0.68)
    run({ type: 'pocket', id: 'patch-1', patch: { shape: 'shield', w: 70, h: 85, graphic: 'star-five', ink: '#c99a2e' }, scale })
    place('patch', 'patch-2', 0.36, 0.4)
    run({ type: 'pocket', id: 'patch-2', patch: { shape: 'circle', w: 90, text: 'FLV', color: '#1f2a44' }, scale })
    place('patch', 'patch-3', 0.66, 0.38)
    run({ type: 'pocket', id: 'patch-3', patch: { w: 110, h: 50, text: 'CLUB 26', color: '#5b6340' }, scale })
    place('rivet', 'rivet-1', 0.54, 0.28)
    run({ type: 'button', id: 'rivet-1', patch: { color: '#b08d3c', size: 12 }, scale })
    place('rivet', 'rivet-2', 0.6, 0.28)
    run({ type: 'button', id: 'rivet-2', patch: { color: '#a8643a', size: 12 }, scale })
    place('snap', 'snap-1', 0.5, 0.58)
    place('snap', 'snap-2', 0.5, 0.5)
    run({ type: 'button', id: 'snap-2', patch: { color: '#4a4b4f', size: 18 }, scale })
    run({ type: 'band', band: 'cuffs', value: { height: 50, color: '#1f2a44' } })
    run({ type: 'band', band: 'hem', value: { height: 60, color: '#1f2a44' } })
    useEditorStore.getState().selectTrim({ trimId: null })
  })
  await expect(state(page)).toHaveAttribute('data-patch-art', '3', { timeout: 60_000 })
  await expect(state(page)).toHaveAttribute('data-cuffs', '2')
  // A graphic arrives a moment after its patch.
  await page.waitForTimeout(1500)
  const dir = '../../docs/evidence/more-trims-2026-12-15'
  const stage = page.locator(STUDIO_STAGE)
  const shots: { name: string; panel: string; x: number; y: number; size: number }[] = [
    { name: 'patches', panel: 'front', x: 0.52, y: 0.55, size: 300 },
    { name: 'rivets', panel: 'front', x: 0.57, y: 0.28, size: 120 },
    { name: 'snaps', panel: 'front', x: 0.5, y: 0.54, size: 140 },
    { name: 'hem-band', panel: 'front', x: 0.35, y: 0.06, size: 220 },
    { name: 'cuff', panel: 'left', x: 0.5, y: 0.15, size: 220 },
  ]

  for (const view of ['Front', '3/4'] as const) {
    await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: view, exact: true }).click()
    await stageStill({ page })
    const box = (await stage.boundingBox())!
    await stage.screenshot({ path: `${dir}/tee-${view === 'Front' ? 'front' : 'three-quarter'}.png` })
    // In close: the camera as near as the studio lets it come.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let step = 0; step < 6; step += 1) await page.mouse.wheel(0, -240)
    await stageStill({ page })

    for (const shot of shots) {
      // A cuff: whichever sleeve's end is in view (each panel's nearest point to the cuff, the closer one).
      const found = shot.panel === 'left' ? [await clothPoint({ page, panel: 'left', x: shot.x, y: shot.y }), await clothPoint({ page, panel: 'right', x: shot.x, y: shot.y })] : [await clothPoint({ page, panel: shot.panel, x: shot.x, y: shot.y })]
      const at = found.filter((each) => each !== null).sort((a, b) => a.distance - b.distance)[0] ?? null
      if (!at) continue
      const half = shot.size / 2
      const x = Math.max(box.x, Math.min(at.x - half, box.x + box.width - shot.size))
      const y = Math.max(box.y, Math.min(at.y - half, box.y + box.height - shot.size))
      await page.screenshot({ path: `${dir}/${shot.name}-${view === 'Front' ? 'front' : 'three-quarter'}.png`, clip: { x, y, width: shot.size, height: shot.size } })
    }
  }

  await context.close()
})

test('a hoodie, finished all round, refuses ribbed bands with the reason; a drawn tee takes them on its drape', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'A laptop pointer')
  test.setTimeout(300_000)
  const email = newEmail({ label: 'trims-bands-drawn' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expectSaved({ page })

  // Into Pattern mode: the Pattern editor's own switches.
  await page.getByRole('switch', { name: 'Pattern', exact: true }).click()
  await expect(page.getByTestId('pattern-editor')).toBeVisible({ timeout: 30_000 })
  const drape = page.getByTestId('pattern-drape-state')
  await expect(drape).toHaveAttribute('data-state', 'ready', { timeout: 120_000 })
  const runs = await drape.getAttribute('data-runs')
  const fields = page.getByTestId('pattern-band-fields')
  await fields.getByRole('switch', { name: 'Ribbed cuffs' }).check()
  await fields.getByRole('switch', { name: 'Ribbed hem band' }).check()
  const trimsState = page.getByTestId('pattern-trims-state')
  await expect(trimsState).toHaveAttribute('data-cuffs', '2', { timeout: 60_000 })
  await expect(trimsState).toHaveAttribute('data-hem', 'true')
  // Knitted on, not draped: the cloth didn't drape again.
  if (runs !== null) expect(await drape.getAttribute('data-runs')).toBe(runs)
  await expectSaved({ page })
  const pattern = await page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head?.content?.pattern?.trims
  }, new URL(page.url()).searchParams.get('cloud')!)
  expect(pattern).toEqual({ cuffs: { height: 60 }, hem: { height: 60 } })

  // A hoodie: its sleeve ends and hem are finished all round.
  await page.goto('/create')
  await page.getByRole('radiogroup', { name: 'Garment' }).getByRole('radio', { name: /Hoodie/ }).click({ timeout: 20_000 })
  await page.getByRole('button', { name: /^Create a hoodie/ }).click({ timeout: 20_000 })
  await expectSaved({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'design')
  await page.goto(url.toString())
  await chooseTool({ page, tool: 'Pockets & buttons' })
  await expect(page.locator(STUDIO_STAGE)).toBeVisible()
  await openGroup({ page, id: 'trims.bands' })
  await expect(page.getByTestId('cuffs-refusal')).toHaveText(/finished all round/, { timeout: 30_000 })
  await expect(page.getByTestId('band-fields').getByRole('switch', { name: 'Ribbed cuffs' })).toBeDisabled()
})
