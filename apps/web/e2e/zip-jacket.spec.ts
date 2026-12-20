import { type Page, expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'

import { openPatternPieces } from './garment-step'
import { deleteAccounts, newEmail, openEntry, signIn, stageStill, STUDIO_STAGE } from './helpers'

/**
 * The zip jacket (client, 19 Dec): a stripe left bare patches, the sleeves'
 * stripes didn't meet the body's, and Pattern mode sewed a long-sleeve
 * shirt with a deep V through which the back's print showed. `coat@2`
 * wraps the print round the body and sleeves, phases the sleeves from the
 * body's zero height, and has a true zip-jacket pattern.
 *
 * Runs on desktop and on `chromium-touch`. With ZIP_JACKET_EVIDENCE=<dir>
 * it also saves stills (stripes front, back, a sleeve; Pattern mode) at the
 * project's size and at 392 px wide.
 */

const EVIDENCE = process.env.ZIP_JACKET_EVIDENCE

type Variant = {
  key: string
  /** Pinned version; left out, the one new designs get. */
  version?: number
  /** Each side's own fill colour (to see the back through the front). */
  sideFills?: boolean
  /** White cloth and a yellow and navy stripe fill on every side ("fill a side"): bare cloth shows white. */
  fills?: boolean
  /** In Pattern mode, from the template's own pattern. */
  pattern?: boolean
}

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function createDesigns({ page, variants }: { page: Page; variants: Variant[] }) {
  return page.evaluate(async (variants) => {
    const { createOwnedDesign } = await import('/src/lib/flp-api/client.ts')
    const { createEmptyCanonicalDocument } = await import('/src/lib/canonical-document.ts')
    const { startPattern } = await import('/src/lib/pattern/start-pattern.ts')
    const out: Array<{ key: string; designId: string; version: number }> = []

    for (const variant of variants) {
      const content = createEmptyCanonicalDocument({ templateId: 'coat', ...(variant.version ? { version: variant.version } : {}) })
      // Yellow and navy: both clearly coloured, so bare cloth (white) and the black stage stand apart.
      content.base = variant.fills ? { kind: 'solid', color: '#ffffff' } : { kind: 'stripes', colors: ['#f2c230', '#1f3a8a'], period: 0.06, angle: 0 }
      content.background = { id: 'black' }
      if (variant.fills) {
        for (const panel of Object.keys(content.panels)) {
          ;(content.panels as Record<string, { layers: unknown[] }>)[panel]!.layers = [
            { id: `fill-${panel}`, kind: 'fill', visible: true, opacity: 1, source: { pattern: 'stripes', colors: ['#f2c230', '#1f3a8a'] }, tile: 0.15, rotation: 0 },
          ]
        }
      }
      if (variant.sideFills) {
        const colours: Record<string, string> = { front: '#d62828', back: '#1d4ed8', left: '#d62828', right: '#d62828' }
        for (const panel of Object.keys(content.panels)) {
          ;(content.panels as Record<string, { layers: unknown[] }>)[panel]!.layers = [
            { id: `fill-${panel}`, kind: 'fill', visible: true, opacity: 1, source: { pattern: 'stripes', colors: [colours[panel], colours[panel]] }, tile: 0.2, rotation: 0 },
          ]
        }
      }
      if (variant.pattern) {
        const pattern = startPattern({ document: content })
        if (!pattern) throw new Error(`coat@${content.template.version} has no pattern`)
        content.pattern = pattern
      }
      const created = await createOwnedDesign({ request: { mutationKey: crypto.randomUUID(), title: `Zip jacket ${variant.key}`, content: content as never } })
      if (!created.ok) throw new Error(`create ${variant.key} failed: ${created.message}`)
      out.push({ key: variant.key, designId: created.data.designId, version: content.template.version })
    }
    return out
  }, variants)
}

async function openDesign({ page, designId, pattern = false }: { page: Page; designId: string; pattern?: boolean }) {
  await page.goto(`/create?cloud=${designId}&step=${pattern ? 'select' : 'design'}`)
  // A pattern is sewn before the design opens: slower than a model.
  await expect(page.getByRole('status').filter({ hasText: 'Saved at' })).toBeVisible({ timeout: pattern ? 120_000 : 30_000 })
  if (pattern) {
    // The drape's state shows with the pattern pieces; then back to Garment, where the stage has the full width.
    await openPatternPieces({ page })
    await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
    await openEntry({ page, id: 'garment' })
  }
  await page.waitForTimeout(2_000)
}

async function look({ page, preset }: { page: Page; preset: string }) {
  await page.evaluate(async (cameraPreset) => {
    const { useEditorStore } = await import('/src/lib/editor-store.ts')
    useEditorStore.getState().setCameraPreset({ cameraPreset: cameraPreset as never })
  }, preset)
  await page.waitForTimeout(1_500)
  await stageStill({ page }).catch(() => undefined)
}

/**
 * The stage with nothing laid over it: the studio's buttons sit on top of the
 * canvas on a desktop and are white, so a count of pixels took them for bare
 * cloth. Everything but the canvas and what holds it (the backdrop) is hidden.
 */
async function stageShot({ page }: { page: Page }) {
  await page.locator(STUDIO_STAGE).evaluate((node) => {
    for (let at: Element | null = node; at; at = at.parentElement) at.setAttribute('data-stage-path', '')
  })
  // An adopted sheet: the app's CSP blocks an injected <style> (Playwright's own `style` option).
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync('body *:not([data-stage-path]) { visibility: hidden !important; transition: none !important; }')
    document.adoptedStyleSheets = [sheet]
  })
  const shot = await page.locator(STUDIO_STAGE).screenshot()
  await page.evaluate(() => {
    document.adoptedStyleSheets = []
  })
  return shot
}

type Census = {
  /** Lit cloth with no colour: bare, unprinted cloth. */
  bare: number
  /** Coloured cloth: the stripes (or a fill). */
  printed: number
  /** Share of the garment that is bare. */
  bareShare: number
  /** Where the garment is on screen (fractions of the stage). */
  box: { x0: number; x1: number; y0: number; y1: number } | null
  /** Pure blue (the back's fill) inside a region of the box, when asked. */
  blueIn?: number
  redIn?: number
}

/**
 * Counts the stage's pixels: the black stage is dark and grey, cloth with
 * print is coloured, bare cloth is lit and grey. `region` (fractions of the
 * garment's own box) also counts blue and red there.
 */
async function census({ page, region }: { page: Page; region?: { x0: number; x1: number; y0: number; y1: number } }): Promise<Census> {
  const png = (await stageShot({ page })).toString('base64')
  return page.evaluate(
    async ({ data, region }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      context.drawImage(image, 0, 0)
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
      const kind = new Uint8Array(image.width * image.height)
      let [bare, printed] = [0, 0]
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]

      for (let index = 0; index < kind.length; index += 1) {
        const [r, g, b] = [pixels[index * 4]!, pixels[index * 4 + 1]!, pixels[index * 4 + 2]!]
        const saturation = Math.max(r, g, b) - Math.min(r, g, b)
        const light = (r + g + b) / 3
        // 1 bare, 2 printed, 0 stage or shadow or hardware.
        kind[index] = saturation >= 32 ? 2 : light > 105 ? 1 : 0
        if (kind[index] === 0) continue
        if (kind[index] === 1) bare += 1
        else printed += 1
        const [x, y] = [index % image.width, Math.floor(index / image.width)]
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }

      let blueIn: number | undefined
      let redIn: number | undefined
      if (region && Number.isFinite(x0)) {
        ;[blueIn, redIn] = [0, 0]
        for (let y = Math.round(y0 + (y1 - y0) * region.y0); y < y0 + (y1 - y0) * region.y1; y += 1) {
          for (let x = Math.round(x0 + (x1 - x0) * region.x0); x < x0 + (x1 - x0) * region.x1; x += 1) {
            const at = (y * image.width + x) * 4
            const [r, g, b] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!]
            if (b > r + 50 && b > g + 30) blueIn += 1
            if (r > b + 50 && r > g + 50) redIn += 1
          }
        }
      }

      return {
        bare,
        printed,
        bareShare: bare / Math.max(1, bare + printed),
        box: Number.isFinite(x0) ? { x0: x0 / image.width, x1: x1 / image.width, y0: y0 / image.height, y1: y1 / image.height } : null,
        ...(blueIn === undefined ? {} : { blueIn, redIn }),
      }
    },
    { data: png, region },
  )
}

/**
 * How far the sleeve's stripes are from the body's near the top of the
 * shoulder, seen from the side. In every column of the screen the seam is
 * found to a quarter of a pixel (`flvPanelPointAt` names each point's print
 * panel); then, from it, the distance up the body to its stripe's edge and
 * down the sleeve to its stripe's edge. Where the stripes run on unbroken the
 * two add up to one band if the colours match at the seam, or two if an edge
 * falls just there; `off` is what is left over, in bands (1 is the most two
 * stripes can be out). Comparing colours alone called a hair's breadth a
 * mismatch wherever the seam ran along an edge. Only the topmost crossings.
 */
async function shoulderCrossings({ page, sleeve }: { page: Page; sleeve: string }) {
  const png = (await stageShot({ page })).toString('base64')
  return page.locator(STUDIO_STAGE).evaluate(
    async (node, { data, sleeve }) => {
      type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
      const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt
      if (!probe) return null
      const rect = node.getBoundingClientRect()
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      context.drawImage(image, 0, 0)
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
      const colour = (clientX: number, clientY: number) => {
        const x = Math.round(((clientX - rect.left) / rect.width) * image.width)
        const y = Math.round(((clientY - rect.top) / rect.height) * image.height)
        const at = (y * image.width + x) * 4
        const [r, b] = [pixels[at]!, pixels[at + 2]!]
        return b > r + 20 ? 'navy' : r > b + 40 ? 'yellow' : 'other'
      }
      /** From a point, the first place along the column where the stripe's colour turns into the other. */
      const edge = ({ clientX, from, step }: { clientX: number; from: number; step: number }) => {
        const start = colour(clientX, from)
        if (start === 'other') return null
        for (let at = from; at > rect.top && at < rect.bottom; at += step) {
          const here = colour(clientX, at)
          if (here !== start && here !== 'other') return { at, colour: start }
        }
        return null
      }
      const step = 3
      const crossings: Array<{ y: number; off: number }> = []
      for (let clientX = rect.left; clientX < rect.right; clientX += 1) {
        let above = probe(clientX, rect.top)
        for (let clientY = rect.top + step; clientY < rect.bottom; clientY += step) {
          const here = probe(clientX, clientY)
          // Body above, sleeve below: the shoulder seam, crossed going down.
          if (above && here && above.panel !== sleeve && here.panel === sleeve) {
            let [body, cap] = [clientY - step, clientY]
            while (cap - body > 0.25) {
              const middle = (body + cap) / 2
              if (probe(clientX, middle)?.panel === sleeve) cap = middle
              else body = middle
            }
            const up = edge({ clientX, from: cap - 2, step: -0.5 })
            const beyond = up && edge({ clientX, from: up.at - 2, step: -0.5 })
            const down = edge({ clientX, from: cap + 2, step: 0.5 })
            if (up && beyond && down) {
              const band = up.at - beyond.at
              const run = (down.at - up.at) / band
              crossings.push({ y: cap, off: Math.abs(run - (up.colour === down.colour ? 1 : 2)) })
            }
          }
          above = here
        }
      }
      crossings.sort((a, b) => a.y - b.y)
      const top = crossings.slice(0, Math.max(6, Math.round(crossings.length * 0.25)))
      return { count: crossings.length, top: top.length, off: top.map((crossing) => crossing.off).sort((a, b) => a - b)[top.length >> 1] ?? null }
    },
    { data: png, sleeve },
  )
}

// These build their designs with the app's own modules, so they run on the dev server (docs/e2e.md).
test('a new zip jacket: stripes leave no bare cloth, meet at the shoulder, and Pattern mode sews a jacket with a closed neck', { tag: '@dev-server' }, async ({ page }) => {
  test.setTimeout(10 * 60_000)
  const email = newEmail({ label: 'zip-jacket' })
  emails.push(email)
  await signIn({ page, email })
  const [stripes, fills, pattern] = await createDesigns({
    page,
    variants: [{ key: 'stripes' }, { key: 'fills', fills: true }, { key: 'pattern', sideFills: true, pattern: true }],
  })
  expect(stripes!.version).toBe(2)

  // 1. A stripe fill on every side of white cloth: no white left from any side.
  await openDesign({ page, designId: fills!.designId })
  for (const preset of ['front', 'back', 'left', 'right', 'threeQuarter']) {
    await look({ page, preset })
    const seen = await census({ page })
    await test.info().attach(`fills ${preset}`, { body: await stageShot({ page }), contentType: 'image/png' })
    expect(seen.printed, preset).toBeGreaterThan(2_000)
    // A seam's shadow or a zip puller can read as grey: under 1.5%, where @1 left 5–20%.
    expect(seen.bareShare, preset).toBeLessThan(0.015)
  }

  // 2. Base stripes meet at the top of each shoulder (render side `left` is the wearer's right sleeve).
  await openDesign({ page, designId: stripes!.designId })
  for (const preset of ['left', 'right']) {
    await look({ page, preset })
    const seam = await shoulderCrossings({ page, sleeve: preset })
    await test.info().attach(`stripes ${preset}`, { body: await stageShot({ page }), contentType: 'image/png' })
    await test.info().attach(`shoulder ${preset}`, { body: JSON.stringify(seam), contentType: 'application/json' })
    expect(seam, preset).not.toBeNull()
    expect(seam!.top, preset).toBeGreaterThanOrEqual(6)
    // Two centimetres, the most the seam is out anywhere (`print-space-sleeves.test.ts`), is under half a band.
    expect(seam!.off!, preset).toBeLessThan(0.45)
  }

  // 3. Pattern mode: a jacket's silhouette, and no back showing through the neck.
  await openDesign({ page, designId: pattern!.designId, pattern: true })
  await look({ page, preset: 'front' })
  // The neck: the top fifth of the garment, its middle third across.
  const neck = await census({ page, region: { x0: 0.33, x1: 0.67, y0: 0, y1: 0.22 } })
  await test.info().attach('pattern front', { body: await stageShot({ page }), contentType: 'image/png' })
  expect(neck.redIn!).toBeGreaterThan(200)
  expect(neck.blueIn!).toBeLessThan(40)
  // Long sleeves, to below the hip: about as tall as wide, as the model is (a shirt's sleeves stop short of its hem).
  const box = neck.box!
  expect((box.y1 - box.y0) / (box.x1 - box.x0)).toBeGreaterThan(0.6)
})

test('a saved zip jacket on @1 keeps its model and look, and is offered the new one', { tag: '@dev-server' }, async ({ page }) => {
  test.setTimeout(3 * 60_000)
  const email = newEmail({ label: 'zip-jacket-v1' })
  emails.push(email)
  await signIn({ page, email })
  const models: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/models/coat')) models.push(path)
  })
  const [saved] = await createDesigns({ page, variants: [{ key: 'v1', version: 1, fills: true }] })
  await openDesign({ page, designId: saved!.designId })
  await look({ page, preset: 'front' })

  // Still the first model, still pinned to it.
  expect(models).toContain('/models/coat.glb')
  expect(models).not.toContain('/models/coat-v2.glb')
  const pinned = await page.evaluate(async () => {
    const { getCanonicalDocument } = await import('/src/lib/editor-store.ts')
    return getCanonicalDocument().template
  })
  expect(pinned).toEqual({ id: 'coat', version: 1 })
  // @1's flat front prints what faces the front: the look it always had, its sleeves' fronts bare.
  const seen = await census({ page })
  expect(seen.bareShare).toBeGreaterThan(0.03)

  // Offered the new jacket, which moves it on only when asked.
  const offer = page.getByRole('status').filter({ hasText: 'earlier Zip jacket' })
  await expect(offer).toBeVisible()
  // The offer wraps in its row: it once ran on one line, wider than the page, with Publish off screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  const wide = (await offer.boundingBox())!
  expect(wide.x + wide.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await offer.getByRole('button', { name: 'Use the new Zip jacket' }).click()
  await expect
    .poll(() => page.evaluate(async () => (await import('/src/lib/editor-store.ts')).getCanonicalDocument().template))
    .toEqual({ id: 'coat', version: 2 })
})

test('evidence stills: stripes front, back and a sleeve, and Pattern mode, at 392 px and desktop', { tag: '@dev-server' }, async ({ page }, testInfo) => {
  test.skip(!EVIDENCE, 'stills only (ZIP_JACKET_EVIDENCE=<dir>)')
  test.setTimeout(10 * 60_000)
  const email = newEmail({ label: 'zip-jacket-stills' })
  emails.push(email)
  await signIn({ page, email })
  const [stripes, pattern] = await createDesigns({ page, variants: [{ key: 'stripes' }, { key: 'pattern', pattern: true }] })
  const out = `${EVIDENCE}/${testInfo.project.name}`
  await mkdir(out, { recursive: true })
  const notes: Record<string, unknown> = { version: stripes!.version }

  for (const [width, height] of [
    [392, 850],
    [1366, 768],
  ] as const) {
    await page.setViewportSize({ width, height })
    await openDesign({ page, designId: stripes!.designId })
    for (const preset of ['front', 'back', 'left', 'threeQuarter']) {
      await look({ page, preset })
      await page.locator(STUDIO_STAGE).screenshot({ path: `${out}/stripes-${preset}-${width}.png` })
      notes[`stripes-${preset}-${width}`] = await census({ page })
    }
    await openDesign({ page, designId: pattern!.designId, pattern: true })
    for (const preset of ['front', 'back']) {
      await look({ page, preset })
      await page.locator(STUDIO_STAGE).screenshot({ path: `${out}/pattern-${preset}-${width}.png` })
    }
  }
  await writeFile(`${out}/census.json`, `${JSON.stringify(notes, null, 2)}\n`)
})
