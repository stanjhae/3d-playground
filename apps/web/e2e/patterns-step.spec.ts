import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { type Locator, type Page, expect, test } from '@playwright/test'

import { wcagViolations } from './a11y'
import { STUDIO_STAGE, chooseTool, createTee, deleteAccounts, expectSaved, materialsTab, newEmail, openEntry, openPanel, signIn, stageStill } from './helpers'
import { show3d } from './print-survives'

/**
 * The Patterns step (client, 19 Dec), between Colour & fabric and Draw: a
 * pattern in the designer's own colours and a ready-made print, each with
 * its own None, and neither lost to the other, to a fabric or to a surface.
 * Runs on the desktop and on the phone and iPad (`TOUCH_SPECS`).
 *
 * Both are read from the 3D canvas's own pixels. The pattern is oxblood on
 * white and the print is blue, so each tells itself by its hue: the print
 * goes on the front alone, so the sleeves show the pattern.
 *
 * `PATTERNS_EVIDENCE_DIR=<folder>` also saves each state there.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const PATTERN = { name: 'Wide stripe', motif: 'wide-stripe', ink: 'Pattern Oxblood', color: '#6b1d2a' }
const PRINT = { name: 'Sea scallops', assetId: 'asset_lib_print-sea-scallops' }

async function evidence({ page, name }: { page: Page; name: string }) {
  const folder = process.env.PATTERNS_EVIDENCE_DIR

  if (folder) {
    mkdirSync(folder, { recursive: true })
    await page.screenshot({ path: path.join(folder, `${name}.png`), animations: 'disabled' })
  }
}

const step = ({ page }: { page: Page }) => page.getByRole('region', { name: 'Patterns', exact: true }).filter({ visible: true })
const colourTab = ({ page }: { page: Page }) => step({ page }).getByRole('tab', { name: /^Patterns in your colours/ })
const printTab = ({ page }: { page: Page }) => step({ page }).getByRole('tab', { name: /^Ready-made prints/ })
const tile = ({ page, name }: { page: Page; name: string }) => step({ page }).getByRole('button', { name, exact: true })

/** A finger where there is one, else the mouse. */
async function press({ page, target }: { page: Page; target: Locator }) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  await (touch ? target.tap() : target.click())
}

type Saved = { base: { kind: string; motif?: string; colors?: string[] }; panels: Record<string, { layers: { kind: string; source?: { assetId?: string } }[] }> }

async function saved({ page }: { page: Page }): Promise<Saved> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head.content
  }, designId)
}

/** The sides a saved design has the print on. */
const printedSides = ({ content }: { content: Saved }) =>
  Object.entries(content.panels).flatMap(([side, panel]) => (panel.layers.some((layer) => layer.source?.assetId === PRINT.assetId) ? [side] : []))

/**
 * How much of the 3D garment's front and sleeves reads red and reads blue,
 * at the points the canvas itself says are on each (`flvPanelPointAt`).
 */
async function hues({ page }: { page: Page }) {
  await show3d({ page })
  await expectSaved({ page })
  await stageStill({ page })
  // A few frames after the still view, so the last change is drawn.
  await page.waitForTimeout(500)
  const stage = page.locator(STUDIO_STAGE)
  const spots = await stage.evaluate((node) => {
    type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
    const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt!
    const rect = node.getBoundingClientRect()
    const found: { x: number; y: number; part: 'front' | 'sleeves' }[] = []

    for (let y = 2; y < rect.height - 2; y += 4) {
      for (let x = 2; x < rect.width - 2; x += 4) {
        const point = probe(rect.left + x, rect.top + y)
        const part = point?.panel === 'front' ? 'front' : point?.panel === 'left' || point?.panel === 'right' ? 'sleeves' : null

        // Clear of the seams.
        if (point && part && point.x > 0.12 && point.x < 0.88 && point.y > 0.12 && point.y < 0.88) {
          found.push({ x, y, part })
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
      const count = { front: { of: 0, red: 0, blue: 0 }, sleeves: { of: 0, red: 0, blue: 0 } }

      for (const { x, y, part } of spots) {
        const at = (y * image.width + x) * 4
        const [r, g, b] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!]
        count[part].of += 1
        count[part].red += r - g > 30 && r - b > 20 ? 1 : 0
        count[part].blue += b - r > 20 ? 1 : 0
      }

      const share = ({ of, red, blue }: { of: number; red: number; blue: number }) => ({ of, red: red / of, blue: blue / of })
      return { front: share(count.front), sleeves: share(count.sleeves) }
    },
    { data: shot.toString('base64'), spots },
  )
}

/** More of a part than this in its hue, and the choice shows; the other way, less than `GONE`. */
const SHOWS = 0.15
const GONE = 0.03

async function expectOnGarment({ page, after, pattern, print }: { page: Page; after: string; pattern: boolean; print: boolean }) {
  const read = await hues({ page })
  await test.info().attach(`after ${after}`, { body: await page.locator(STUDIO_STAGE).screenshot(), contentType: 'image/png' })
  console.log(`[patterns] ${after}: ${JSON.stringify(read, (_, value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value))}`)
  expect(read.front.of, 'enough of the front is in view').toBeGreaterThan(100)
  expect(read.sleeves.of, 'enough of the sleeves is in view').toBeGreaterThan(20)

  if (pattern) {
    expect.soft(read.sleeves.red, `the pattern shows on the sleeves after ${after}`).toBeGreaterThan(SHOWS)
  } else {
    expect.soft(read.sleeves.red, `no pattern on the sleeves after ${after}`).toBeLessThan(GONE)
  }

  if (print) {
    expect.soft(read.front.blue, `the print shows on the front after ${after}`).toBeGreaterThan(SHOWS)
  } else {
    expect.soft(read.front.blue, `no print on the front after ${after}`).toBeLessThan(GONE)
  }

  // The print was for the front alone.
  expect.soft(read.sleeves.blue, `no print on the sleeves after ${after}`).toBeLessThan(GONE)
}

/**
 * Tile names cut inside a word ("Windowpa / ne" on desktop, 20 Dec): every
 * word of every name in the open tab sits on one line, inside its tile.
 */
async function brokenNames({ page }: { page: Page }) {
  return step({ page })
    .locator('[data-pattern-name]')
    .evaluateAll((nodes) =>
      nodes.flatMap((node) => {
        const text = node.firstChild
        const label = node.textContent ?? ''
        const bad: string[] = []

        if (!text || node.scrollWidth > node.clientWidth + 0.5) {
          bad.push(`${label}: wider than its tile`)
        }

        for (const match of label.matchAll(/\S+/g)) {
          const range = document.createRange()
          range.setStart(text!, match.index!)
          range.setEnd(text!, match.index! + match[0].length)
          const lines = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)))

          if (lines.size > 1) {
            bad.push(`${label}: "${match[0]}" split over ${lines.size} lines`)
          }
        }

        return bad
      }),
    )
}

const size = ({ page }: { page: Page }) => `${page.viewportSize()!.width}`

test('from Colour & fabric, Next opens Patterns; a pattern and a print both stay through fabric and surface, and each clears alone', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'patterns-step' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expectSaved({ page })
  await openPanel({ page, name: 'Colour & fabric' })
  const tools = page.locator('[data-studio-part="tools"]')
  await press({ page, target: tools.getByRole('button', { name: 'Next: Patterns', exact: true }) })
  await expect(step({ page })).toBeVisible()
  await expect(tools.getByRole('button', { name: 'Next: Draw', exact: true })).toBeVisible()
  await expect(colourTab({ page })).toHaveAttribute('aria-selected', 'true')
  await expect(tile({ page, name: 'None, no pattern' })).toHaveAttribute('aria-pressed', 'true')
  await evidence({ page, name: `${size({ page })}-1-step` })

  // A pattern over the cloth's own colour, then a colour of its own.
  const cloth = (await saved({ page })).base
  await press({ page, target: tile({ page, name: PATTERN.name }) })
  await expect(tile({ page, name: PATTERN.name })).toHaveAttribute('aria-pressed', 'true')
  await expect(tile({ page, name: PATTERN.name }).locator('[data-pattern-tick]')).toBeVisible()
  const controls = page.getByTestId('base-pattern-controls')
  await expect(controls).toContainText(/\d+(\.\d)? cm repeat/)
  await press({ page, target: controls.getByRole('button', { name: PATTERN.ink, exact: true }) })
  await expect.poll(async () => (await saved({ page })).base, { timeout: 20_000 }).toMatchObject({ kind: 'motif', motif: PATTERN.motif, colors: [(cloth as { color?: string }).color ?? expect.any(String), PATTERN.color] })
  await expectOnGarment({ page, after: 'a pattern in oxblood', pattern: true, print: false })
  await evidence({ page, name: `${size({ page })}-2-pattern` })

  // A ready-made print on the front alone.
  await press({ page, target: printTab({ page }) })
  await press({ page, target: step({ page }).getByRole('radiogroup', { name: 'Where the print goes' }).getByRole('radio', { name: 'Front', exact: true }) })
  await press({ page, target: tile({ page, name: PRINT.name }) })
  await expect(tile({ page, name: PRINT.name })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('ready-print-controls')).toContainText('Your pattern stays underneath.')
  await expect(page.getByTestId('ready-print-controls')).toContainText(/\d+(\.\d)? cm repeat/)
  await expect.poll(async () => printedSides({ content: await saved({ page }) }), { timeout: 20_000 }).toEqual(['front'])
  await expectOnGarment({ page, after: 'a print on the front', pattern: true, print: true })
  await evidence({ page, name: `${size({ page })}-3-print` })

  // Another fabric, then another surface.
  await openPanel({ page, name: 'Colour & fabric' })
  await materialsTab({ page, name: 'Fabric' })
  await press({ page, target: page.getByTestId('fabric-chooser').getByRole('button', { name: /^Linen/ }).first() })
  await expectOnGarment({ page, after: 'a fabric change', pattern: true, print: true })
  await materialsTab({ page, name: 'Surface' })
  await press({ page, target: page.getByRole('group', { name: 'Surface' }).getByRole('button', { name: 'Knit', exact: true }) })
  await expectOnGarment({ page, after: 'a surface change', pattern: true, print: true })

  // None on one kind leaves the other: the pattern off, then back, then the print off.
  await openEntry({ page, id: 'patterns' })
  await press({ page, target: colourTab({ page }) })
  await press({ page, target: tile({ page, name: 'None, no pattern' }) })
  await expectOnGarment({ page, after: 'None on the pattern', pattern: false, print: true })
  expect(printedSides({ content: await saved({ page }) })).toEqual(['front'])
  await press({ page, target: page.getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).first() })
  await expectOnGarment({ page, after: 'Undo', pattern: true, print: true })
  await press({ page, target: printTab({ page }) })
  await press({ page, target: tile({ page, name: 'None, no ready-made print' }) })
  await expectOnGarment({ page, after: 'None on the print', pattern: true, print: false })
  const last = await saved({ page })
  expect(printedSides({ content: last })).toEqual([])
  expect(last.base).toMatchObject({ kind: 'motif', motif: PATTERN.motif, colors: [expect.any(String), PATTERN.color] })
})

test('changing the pattern or the print never takes off what is drawn, typed or placed', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'patterns-keep' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: 'Text' })
  await expectSaved({ page })
  await page.getByPlaceholder('Your text').fill('HELLO')
  const kinds = async () => (await saved({ page })).panels.front?.layers.map((layer) => layer.kind)
  await expect.poll(kinds, { timeout: 20_000 }).toEqual(['text'])

  await openEntry({ page, id: 'patterns' })

  for (const name of ['Gingham', 'Zebra', 'None, no pattern']) {
    await press({ page, target: tile({ page, name }) })
    await expect(tile({ page, name })).toHaveAttribute('aria-pressed', 'true')
  }

  await press({ page, target: printTab({ page }) })

  // Every side, then another in its place: the words stay, on top.
  for (const name of ['Terrazzo', 'Paisley']) {
    await press({ page, target: tile({ page, name }) })
    await expect(tile({ page, name })).toHaveAttribute('aria-pressed', 'true')
  }

  await expect.poll(kinds, { timeout: 20_000 }).toEqual(['fill', 'text'])
  await press({ page, target: tile({ page, name: 'None, no ready-made print' }) })
  await expect.poll(kinds, { timeout: 20_000 }).toEqual(['text'])
})

for (const view of [
  { name: 'phone-392', use: { viewport: { width: 392, height: 851 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
  { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
] as const) {
  test.describe(view.name, () => {
    test.use({ ...view.use, colorScheme: 'dark' })

    test(`both kinds read in dark and fit the width, every choice named and 44 px @${view.name}`, async ({ page }) => {
      test.skip(test.info().project.name !== 'chromium', 'It sets its own sizes, so once is enough')
      test.setTimeout(180_000)
      const email = newEmail({ label: `patterns-${view.name}` })
      emails.push(email)
      await signIn({ page, email })
      await createTee({ page, tool: null })
      await chooseTool({ page, tool: 'Patterns' })
      const found: string[] = []

      for (const [tab, name] of [
        [colourTab, 'Tartan'],
        [printTab, 'Lemon grove'],
      ] as const) {
        await press({ page, target: tab({ page }) })
        await press({ page, target: tile({ page, name }) })
        await expect(tile({ page, name })).toHaveAttribute('aria-pressed', 'true')
        // Our own dark page colour, not the browser's.
        expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(17, 19, 24)')
        found.push(...(await wcagViolations({ page, name: `Patterns, ${name} @${view.name}` })))

        const boxes = await step({ page })
          .locator('[data-pattern-tile], [role="tab"], [role="radio"]')
          .evaluateAll((nodes) => nodes.map((node) => ({ name: node.getAttribute('aria-label') ?? node.textContent, width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height })))
        expect(boxes.length).toBeGreaterThan(20)
        expect(boxes.filter((box) => !box.name || box.width < 44 || box.height < 44)).toEqual([])
        // Every name in the tab, not only the ones on screen: 26 patterns, or 22 prints.
        expect(await step({ page }).locator('[data-pattern-name]').count()).toBeGreaterThanOrEqual(name === 'Tartan' ? 26 : 22)
        expect(await brokenNames({ page })).toEqual([])
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
        expect(await step({ page }).evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0)

        // A pick far down the list: the link under its row leads up to the settings it brought in.
        await press({ page, target: step({ page }).getByRole('button', { name: name === 'Tartan' ? 'Change its colour and size' : 'Change its size', exact: true }) })
        await expect(page.getByTestId(name === 'Tartan' ? 'base-pattern-controls' : 'ready-print-controls')).toBeInViewport()

        for (const scheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme: scheme })
          expect(await brokenNames({ page }), `names @${view.name}, ${scheme}`).toEqual([])
          await evidence({ page, name: `${view.name}-${name === 'Tartan' ? 'your-colours' : 'ready-made'}-${scheme}` })
        }
      }

      expect(found).toEqual([])
    })
  })
}
