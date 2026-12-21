import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { type Locator, type Page, expect, test } from '@playwright/test'

import { STUDIO_STAGE, createTee, deleteAccounts, expectSaved, materialsTab, newEmail, openEntry, openPanel, signIn, stageStill } from './helpers'
import { show3d } from './print-survives'

/**
 * The gradient base (client, 21 Dec: "pick two colours and say where each
 * sits, and have them blend"): in Patterns, "Gradient" beside the patterns,
 * two colours named by where they sit, a direction and where they meet.
 * Read from the 3D canvas's own pixels near the shoulders and near the hem,
 * through a fabric change and a reload. Runs on the desktop and the phone.
 *
 * `GRADIENT_EVIDENCE_DIR=<folder>` also saves each state there.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const BLUE = '#1c54d4'
const YELLOW = '#ffd500'

const step = ({ page }: { page: Page }) => page.getByRole('region', { name: 'Patterns', exact: true }).filter({ visible: true })
const tile = ({ page, name }: { page: Page; name: string }) => step({ page }).getByRole('button', { name, exact: true })
const settings = ({ page }: { page: Page }) => page.getByTestId('base-pattern-controls')

async function press({ page, target }: { page: Page; target: Locator }) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  await (touch ? target.tap() : target.click())
}

async function evidence({ page, name }: { page: Page; name: string }) {
  const folder = process.env.GRADIENT_EVIDENCE_DIR

  if (folder) {
    mkdirSync(folder, { recursive: true })
    await page.screenshot({ path: path.join(folder, `${name}.png`), animations: 'disabled' })
  }
}

type Saved = { base: { kind: string; color?: string; colors?: string[]; direction?: string; midpoint?: number } }

async function saved({ page }: { page: Page }): Promise<Saved> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head.content
  }, designId)
}

type Rgb = { r: number; g: number; b: number; of: number }

/**
 * The 3D front's mean colour near the shoulders (the top fifth of the front
 * panel) and near the hem (the bottom fifth), at the points the canvas
 * itself says are on the front (`flvPanelPointAt`).
 */
async function topAndHem({ page }: { page: Page }) {
  await show3d({ page })
  await expectSaved({ page })
  await stageStill({ page })
  await page.waitForTimeout(500)
  const stage = page.locator(STUDIO_STAGE)
  const spots = await stage.evaluate((node) => {
    type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
    const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt!
    const rect = node.getBoundingClientRect()
    const found: { x: number; y: number; part: 'top' | 'hem' }[] = []

    for (let y = 2; y < rect.height - 2; y += 3) {
      for (let x = 2; x < rect.width - 2; x += 3) {
        const point = probe(rect.left + x, rect.top + y)

        // Clear of the side seams.
        if (point?.panel === 'front' && point.x > 0.2 && point.x < 0.8) {
          const part = point.y > 0.72 ? 'top' : point.y < 0.2 ? 'hem' : null

          if (part) {
            found.push({ x, y, part })
          }
        }
      }
    }

    return found
  })
  const shot = await stage.screenshot({ scale: 'css' })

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

/** Blue reads blue over red; yellow reads red and green well over blue. */
const blueness = ({ r, b }: Rgb) => b - r
const yellowness = ({ r, g, b }: Rgb) => (r + g) / 2 - b

async function expectBlend({ page, after, top }: { page: Page; after: string; top: 'blue' | 'yellow' }) {
  const read = await topAndHem({ page })
  await test.info().attach(`after ${after}`, { body: await page.locator(STUDIO_STAGE).screenshot(), contentType: 'image/png' })
  console.log(`[gradient] ${after}: ${JSON.stringify(read, (_, value) => (typeof value === 'number' ? Math.round(value) : value))}`)
  expect(read.top.of, 'enough of the front near the shoulders is in view').toBeGreaterThan(30)
  expect(read.hem.of, 'enough of the front near the hem is in view').toBeGreaterThan(30)
  const [blue, yellow] = top === 'blue' ? [read.top, read.hem] : [read.hem, read.top]
  expect.soft(blueness(blue), `blue at the ${top === 'blue' ? 'top' : 'hem'} after ${after}`).toBeGreaterThan(40)
  expect.soft(yellowness(yellow), `yellow at the ${top === 'blue' ? 'hem' : 'top'} after ${after}`).toBeGreaterThan(60)
  // And the two ends differ, as chosen: not one colour all over.
  expect.soft(blueness(blue) - blueness(yellow), `the top and the hem differ after ${after}`).toBeGreaterThan(80)
}

test('Gradient: two colours named by where they sit and a direction, read at the top and hem in 3D, through a fabric change and a reload', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'gradient' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expectSaved({ page })
  const cloth = (await saved({ page })).base
  expect(cloth.kind).toBe('solid')

  await openEntry({ page, id: 'patterns' })
  await evidence({ page, name: 'before-pick' })
  await press({ page, target: tile({ page, name: 'Gradient' }) })
  await expect(tile({ page, name: 'Gradient' })).toHaveAttribute('aria-pressed', 'true')
  // It starts from the cloth colour, at the top.
  await expect.poll(async () => (await saved({ page })).base, { timeout: 20_000 }).toMatchObject({ kind: 'gradient', colors: [cloth.color, expect.any(String)], direction: 'down', midpoint: 0.5 })

  // Each colour is named for where it sits.
  await expect(settings({ page }).locator('[data-gradient-end="first"]')).toHaveText('Top colour')
  await expect(settings({ page }).locator('[data-gradient-end="second"]')).toHaveText('Bottom colour')
  await press({ page, target: settings({ page }).getByRole('button', { name: 'Top Blue', exact: true }) })
  await press({ page, target: settings({ page }).getByRole('button', { name: 'Bottom Yellow', exact: true }) })
  await expect.poll(async () => (await saved({ page })).base, { timeout: 20_000 }).toMatchObject({ kind: 'gradient', colors: [BLUE, YELLOW], direction: 'down' })
  await expectBlend({ page, after: 'blue at the top, yellow at the hem', top: 'blue' })
  await evidence({ page, name: 'top-to-bottom' })

  // Bottom to top: the labels follow, and the 3D turns over.
  await openEntry({ page, id: 'patterns' })
  await press({ page, target: settings({ page }).getByRole('radiogroup', { name: 'Gradient direction' }).getByRole('radio', { name: 'Bottom to top', exact: true }) })
  await expect(settings({ page }).locator('[data-gradient-end="first"]')).toHaveText('Bottom colour')
  await expect(settings({ page }).locator('[data-gradient-end="second"]')).toHaveText('Top colour')
  await expect.poll(async () => (await saved({ page })).base, { timeout: 20_000 }).toMatchObject({ kind: 'gradient', colors: [BLUE, YELLOW], direction: 'up' })
  await expectBlend({ page, after: 'bottom to top', top: 'yellow' })
  await evidence({ page, name: 'bottom-to-top' })

  // One undo step per change: Undo puts the direction back, Redo brings it again.
  await press({ page, target: page.getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).first() })
  await expect.poll(async () => (await saved({ page })).base, { timeout: 20_000 }).toMatchObject({ kind: 'gradient', colors: [BLUE, YELLOW], direction: 'down' })
  await press({ page, target: page.getByRole('button', { name: 'Redo', exact: true }).filter({ visible: true }).first() })
  await expect.poll(async () => (await saved({ page })).base, { timeout: 20_000 }).toMatchObject({ kind: 'gradient', colors: [BLUE, YELLOW], direction: 'up' })

  // Another fabric: the gradient stays.
  await openPanel({ page, name: 'Colour & fabric' })
  await materialsTab({ page, name: 'Fabric' })
  await press({ page, target: page.getByTestId('fabric-chooser').getByRole('button', { name: /^Linen/ }).first() })
  // Colour & fabric frames the cloth close up; back in Patterns the whole front is in view again.
  await openEntry({ page, id: 'patterns' })
  await expect(tile({ page, name: 'Gradient' })).toHaveAttribute('aria-pressed', 'true')
  await expectBlend({ page, after: 'a fabric change', top: 'yellow' })

  // Saved: a reload brings the same gradient back.
  await page.reload()
  await expect(page.locator(STUDIO_STAGE)).toBeVisible({ timeout: 60_000 })
  await expectBlend({ page, after: 'a reload', top: 'yellow' })
  expect((await saved({ page })).base).toMatchObject({ kind: 'gradient', colors: [BLUE, YELLOW], direction: 'up', midpoint: 0.5 })
  await openEntry({ page, id: 'patterns' })
  await expect(tile({ page, name: 'Gradient' })).toHaveAttribute('aria-pressed', 'true')
  await expect(settings({ page }).getByRole('radio', { name: 'Bottom to top', exact: true })).toHaveAttribute('aria-checked', 'true')
  await evidence({ page, name: 'after-reload' })

  // None clears it.
  await press({ page, target: tile({ page, name: 'None, no pattern' }) })
  await expect.poll(async () => (await saved({ page })).base, { timeout: 20_000 }).toMatchObject({ kind: 'solid' })
})
