import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { type Locator, type Page, expect, test } from '@playwright/test'

import { createGarment } from './blank-design'
import { STUDIO_STAGE, createTee, deleteAccounts, expectSaved, materialsTab, newEmail, openEntry, openPanel, signIn, stageStill } from './helpers'
import { show3d } from './print-survives'

/**
 * Colour blend areas (client, 21 Dec: "define specific areas directly on the
 * 3D garment and create smooth colour transitions between them"): in
 * Patterns, "Colour areas" starts two colour points on the front; a third is
 * placed by tapping the 3D garment. The blend is read from the 3D canvas's
 * own pixels near the shoulders and near the hem, through a fabric change
 * and a reload. Runs on the desktop and the phone.
 *
 * `BLEND_EVIDENCE_DIR=<folder>` also saves each state there.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const BLUE = '#1c54d4'
const YELLOW = '#ffd500'
const TILE = 'Colour areas: colours you place on the garment, blending between them'

const step = ({ page }: { page: Page }) => page.getByRole('region', { name: 'Patterns', exact: true }).filter({ visible: true })
const tile = ({ page }: { page: Page }) => step({ page }).getByRole('button', { name: TILE, exact: true })
const settings = ({ page }: { page: Page }) => page.getByTestId('base-pattern-controls')
const row = ({ page, index }: { page: Page; index: number }) => settings({ page }).locator(`[data-blend-point-row="${index}"]`)

async function touchDevice({ page }: { page: Page }) {
  return page.evaluate(() => navigator.maxTouchPoints > 0)
}

async function press({ page, target }: { page: Page; target: Locator }) {
  await ((await touchDevice({ page })) ? target.tap() : target.click())
}

/** The page as it is, named for the device ("desktop", or "phone-392" on the touch project). */
async function evidence({ page, name }: { page: Page; name: string }) {
  const folder = process.env.BLEND_EVIDENCE_DIR

  if (folder) {
    mkdirSync(folder, { recursive: true })
    const device = test.info().project.name === 'chromium' ? 'desktop' : 'phone-392'
    await page.screenshot({ path: path.join(folder, `${name}-${device}.jpg`), type: 'jpeg', quality: 82, animations: 'disabled' })
  }
}

type SavedPoint = { panel: string; x: number; y: number; color: string }
type Saved = { base: { kind: string; color?: string; points?: SavedPoint[] } }

async function saved({ page }: { page: Page }): Promise<Saved> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head.content
  }, designId)
}

type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
type Rgb = { r: number; g: number; b: number; of: number }

/** Canvas points (CSS pixels within the stage) and the garment place each shows. */
async function garmentSpots({ page }: { page: Page }) {
  return page.locator(STUDIO_STAGE).evaluate((node) => {
    const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt!
    const rect = node.getBoundingClientRect()
    const found: { x: number; y: number; panel: string; u: number; v: number }[] = []

    for (let y = 2; y < rect.height - 2; y += 3) {
      for (let x = 2; x < rect.width - 2; x += 3) {
        const point = probe(rect.left + x, rect.top + y)

        if (point) {
          found.push({ x, y, panel: point.panel, u: point.x, v: point.y })
        }
      }
    }

    return { spots: found, left: rect.left, top: rect.top }
  })
}

/** The 3D front's mean colour near the shoulders (top fifth) and near the hem (bottom fifth), clear of the side seams. */
async function topAndHem({ page }: { page: Page }) {
  await show3d({ page })
  // Picking a point on a sleeve turns the camera to that sleeve: face the front again.
  const front = page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front', exact: true }).filter({ visible: true })

  if ((await front.count()) > 0 && (await front.first().getAttribute('aria-checked')) !== 'true') {
    await press({ page, target: front.first() })
  }

  await expectSaved({ page })
  await stageStill({ page })
  await page.waitForTimeout(500)
  const { spots: all } = await garmentSpots({ page })
  const spots = all.flatMap((spot) => {
    if (spot.panel !== 'front' || spot.u < 0.2 || spot.u > 0.8) {
      return []
    }

    const part = spot.v > 0.72 ? ('top' as const) : spot.v < 0.2 ? ('hem' as const) : null
    return part ? [{ x: spot.x, y: spot.y, part }] : []
  })
  const shot = await page.locator(STUDIO_STAGE).screenshot({ scale: 'css' })

  return page.evaluate(
    async ({ data, spots }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
      const sum = { top: { r: 0, g: 0, b: 0, of: 0 }, hem: { r: 0, g: 0, b: 0, of: 0 } }

      for (const { x, y, part } of spots) {
        const at = (y * image.width + x) * 4
        sum[part].r += pixels[at]!
        sum[part].g += pixels[at + 1]!
        sum[part].b += pixels[at + 2]!
        sum[part].of += 1
      }

      const mean = ({ r, g, b, of }: { r: number; g: number; b: number; of: number }) => ({ r: r / of, g: g / of, b: b / of, of })
      return { top: mean(sum.top), hem: mean(sum.hem) }
    },
    { data: shot.toString('base64'), spots },
  )
}

const blueness = ({ r, b }: Rgb) => b - r
const yellowness = ({ r, g, b }: Rgb) => (r + g) / 2 - b

/** Blue near the shoulders (point 1), yellow near the hem (point 2), and the two ends differ. */
async function expectBlend({ page, after }: { page: Page; after: string }) {
  const read = await topAndHem({ page })
  await test.info().attach(`after ${after}`, { body: await page.locator(STUDIO_STAGE).screenshot(), contentType: 'image/png' })
  console.log(`[blend] ${after}: ${JSON.stringify(read, (_, value) => (typeof value === 'number' ? Math.round(value) : value))}`)
  expect(read.top.of, 'enough of the front near the shoulders is in view').toBeGreaterThan(30)
  expect(read.hem.of, 'enough of the front near the hem is in view').toBeGreaterThan(30)
  expect.soft(blueness(read.top), `blue near the shoulders after ${after}`).toBeGreaterThan(40)
  expect.soft(yellowness(read.hem), `yellow near the hem after ${after}`).toBeGreaterThan(60)
  expect.soft(blueness(read.top) - blueness(read.hem), `the shoulders and the hem differ after ${after}`).toBeGreaterThan(80)
}

/** With "Add a colour point" armed: a tap on a sleeve the 3D canvas shows. */
async function tapASleeve({ page }: { page: Page }) {
  await stageStill({ page })
  const { spots, left, top } = await garmentSpots({ page })
  const sleeve = spots.filter((spot) => spot.panel !== 'front' && spot.panel !== 'back' && spot.panel !== 'hood')
  expect(sleeve.length, 'a sleeve is in view').toBeGreaterThan(20)
  const target = sleeve[Math.floor(sleeve.length / 2)]!

  if (await touchDevice({ page })) {
    await page.touchscreen.tap(left + target.x, top + target.y)
  } else {
    await page.mouse.click(left + target.x, top + target.y)
  }
}

async function recolour({ page, index, name }: { page: Page; index: number; name: string }) {
  if ((await row({ page, index }).getAttribute('aria-pressed')) !== 'true') {
    await press({ page, target: row({ page, index }) })
  }

  await press({ page, target: settings({ page }).getByRole('button', { name: `Point ${index + 1} ${name}`, exact: true }) })
}

test('Colour areas: points on the garment blend in 3D, a third placed by tapping it, through a fabric change and a reload', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'blend' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expectSaved({ page })
  const cloth = (await saved({ page })).base
  expect(cloth.kind).toBe('solid')

  await openEntry({ page, id: 'patterns' })
  await evidence({ page, name: 'before-pick' })
  await press({ page, target: tile({ page }) })
  await expect(tile({ page })).toHaveAttribute('aria-pressed', 'true')
  // Two points on the front, the cloth colour first, high on the chest.
  await expect.poll(async () => (await saved({ page })).base, { timeout: 20_000 }).toMatchObject({
    kind: 'blend',
    points: [
      { panel: 'front', color: cloth.color },
      { panel: 'front', color: expect.any(String) },
    ],
  })
  await expect(settings({ page }).getByTestId('blend-line')).toHaveText(/fades smoothly/)

  await recolour({ page, index: 0, name: 'Blue' })
  await recolour({ page, index: 1, name: 'Yellow' })
  await expect.poll(async () => (await saved({ page })).base.points?.map((point) => point.color), { timeout: 20_000 }).toEqual([BLUE, YELLOW])
  await expectBlend({ page, after: 'blue and yellow points' })
  // A handle on the 3D garment for each point, named for it.
  await expect(page.locator('[data-blend-handle]').filter({ visible: true })).toHaveCount(2)
  await expect(page.locator('[data-blend-handle]').first()).toHaveAccessibleName(/^Colour point 1, Blue/)
  await evidence({ page, name: 'two-points' })

  // A third, on a sleeve: Add a colour point, then tap the garment there.
  await openEntry({ page, id: 'patterns' })
  await press({ page, target: settings({ page }).getByTestId('blend-add-point') })
  await expect(settings({ page }).getByTestId('blend-hint')).toHaveText(/Now tap the garment/)
  await tapASleeve({ page })

  await expect.poll(async () => (await saved({ page })).base.points?.length, { timeout: 20_000 }).toBe(3)
  const placed = (await saved({ page })).base.points![2]!
  expect(placed.panel).not.toBe('front')
  expect([BLUE, YELLOW]).not.toContain(placed.color)
  await expect(row({ page, index: 2 })).toHaveAttribute('aria-pressed', 'true')
  await expectBlend({ page, after: 'a third point on a sleeve' })
  await evidence({ page, name: 'three-points' })

  // One undo step: Undo takes the new point away, Redo brings it back.
  await press({ page, target: page.getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).first() })
  await expect.poll(async () => (await saved({ page })).base.points?.length, { timeout: 20_000 }).toBe(2)
  await press({ page, target: page.getByRole('button', { name: 'Redo', exact: true }).filter({ visible: true }).first() })
  await expect.poll(async () => (await saved({ page })).base.points?.length, { timeout: 20_000 }).toBe(3)

  // Another fabric: the blend stays.
  await openPanel({ page, name: 'Colour & fabric' })
  await materialsTab({ page, name: 'Fabric' })
  await press({ page, target: page.getByTestId('fabric-chooser').getByRole('button', { name: /^Linen/ }).first() })
  await openEntry({ page, id: 'patterns' })
  await expect(tile({ page })).toHaveAttribute('aria-pressed', 'true')
  await expectBlend({ page, after: 'a fabric change' })
  const before = (await saved({ page })).base.points

  // Saved: a reload brings the same points back.
  await page.reload()
  await expect(page.locator(STUDIO_STAGE)).toBeVisible({ timeout: 60_000 })
  await expectBlend({ page, after: 'a reload' })
  expect((await saved({ page })).base).toMatchObject({ kind: 'blend', points: before })
  await openEntry({ page, id: 'patterns' })
  await expect(tile({ page })).toHaveAttribute('aria-pressed', 'true')
  await expect(settings({ page }).getByRole('list', { name: 'Colour points' }).getByRole('listitem')).toHaveCount(3)
  await evidence({ page, name: 'after-reload' })

  // Removing a point is one change; two is the least.
  await press({ page, target: row({ page, index: 2 }) })
  await expect(row({ page, index: 2 })).toHaveAttribute('aria-pressed', 'true')
  await press({ page, target: settings({ page }).getByTestId('blend-remove-point') })
  await expect.poll(async () => (await saved({ page })).base.points?.length, { timeout: 20_000 }).toBe(2)

  // None clears it.
  await press({ page, target: step({ page }).getByRole('button', { name: 'None, no pattern', exact: true }) })
  await expect.poll(async () => (await saved({ page })).base, { timeout: 20_000 }).toMatchObject({ kind: 'solid' })
})

/**
 * The PR's pictures, only when `BLEND_EVIDENCE_DIR` names a folder: a tee and
 * a hoodie (front, back, sleeves and hood), before and after, light and dark.
 */
test('Colour areas evidence: tee and hoodie, before and after, light and dark', async ({ page }) => {
  test.skip(!process.env.BLEND_EVIDENCE_DIR, 'pictures for the PR only')
  test.setTimeout(300_000)
  const email = newEmail({ label: 'blend-evidence' })
  emails.push(email)
  await signIn({ page, email })
  const camera = (name: string) => page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name, exact: true }).filter({ visible: true }).first()
  const both = async (name: string) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await page.waitForTimeout(400)
      await stageStill({ page })
      await evidence({ page, name: `${name}-${colorScheme}` })
    }
  }

  for (const garment of ['tee', 'hoodie']) {
    await createGarment({ page, garment })
    await openEntry({ page, id: 'patterns' })
    await show3d({ page })
    await both(`${garment}-before`)

    await press({ page, target: tile({ page }) })
    await expect.poll(async () => (await saved({ page })).base.kind, { timeout: 20_000 }).toBe('blend')
    await recolour({ page, index: 0, name: 'Blue' })
    await recolour({ page, index: 1, name: 'Yellow' })
    await press({ page, target: settings({ page }).getByTestId('blend-add-point') })
    await tapASleeve({ page })
    await expect.poll(async () => (await saved({ page })).base.points?.length, { timeout: 20_000 }).toBe(3)
    await recolour({ page, index: 2, name: 'Red' })
    await expectSaved({ page })
    await press({ page, target: camera('3/4') })
    await both(`${garment}-after`)
    await press({ page, target: camera('Back') })
    await both(`${garment}-after-back`)
  }
})
