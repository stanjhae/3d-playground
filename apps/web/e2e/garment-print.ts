import { type Page, type TestInfo, expect, test } from '@playwright/test'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { STUDIO_STAGE, deleteAccounts, newEmail, signIn, stageStill } from './helpers'

/**
 * The journeys of a garment printed all round (client, 19 Dec: "some areas
 * have not been fully colored", sleeves not matching the body), for the
 * garments that got it after the zip jacket (`zip-jacket.spec.ts`):
 *
 * 1. A new design: a stripe reaches every side and sleeve in the 3D view, and
 *    meets itself at the top of each shoulder.
 * 2. A design saved on the earlier version (`fixtures/<id>-v<before>.json`,
 *    `versions.before`, 1 unless said) opens on its own model and looks as it
 *    did before the new version came (`fixtures/<id>-v<before>.<size>.golden.json`),
 *    and is offered the new one.
 * 3. With `gradients`, a two-colour blend runs on from the body into each sleeve.
 *
 * With GARMENT_PRINT_EVIDENCE=<dir> it also saves stills of both versions.
 * GARMENT_PRINT_GOLDEN=write rewrites the pictures the saved design is held
 * to: only on code from before the garment's new version.
 */

const EVIDENCE = process.env.GARMENT_PRINT_EVIDENCE
const WRITE_GOLDEN = process.env.GARMENT_PRINT_GOLDEN === 'write'
const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url))
const PRESETS = ['front', 'back', 'left', 'right', 'threeQuarter'] as const
type Preset = (typeof PRESETS)[number]
type Look = 'stripes' | 'check' | 'fills' | 'gradient-down' | 'gradient-right'

export type GarmentPrint = {
  /** The template's id, and its name in the studio's offer of the new version. */
  id: string
  name: string
  /** The most of a side that may read as bare: its plain lining in a neck or hood, seen from there. */
  bare?: Partial<Record<Preset, number>>
  /** The most a stripe may be out at the top of a shoulder, in bands (6 cm of cloth has two). */
  seamOff?: number
  /** The version saved designs are on and the new one: 1 and 2 unless said (the T-shirt's are 7 and 8). */
  versions?: { before: number; after: number }
  /** Their model files: `/models/<id>.glb` and `/models/<id>-v2.glb` unless said. */
  models?: { before: string; after: string }
  /**
   * Also read a two-colour blend where each sleeve meets the body: top to bottom it must run on (a step of at
   * most `most` of the blend); left to right a sleeve's rows run round the arm, meeting the body's across only
   * at the top of the shoulder, so it is held only to be no worse than the version before.
   */
  gradients?: { most: number }
}

async function createDesign({ page, id, version, look }: { page: Page; id: string; version?: number; look: Look }) {
  return page.evaluate(
    async ({ id, version, look }) => {
      const { createOwnedDesign } = await import('/src/lib/flp-api/client.ts')
      const { createEmptyCanonicalDocument } = await import('/src/lib/canonical-document.ts')
      const content = createEmptyCanonicalDocument({ templateId: id as never, ...(version ? { version } : {}) })
      // Yellow and navy: both clearly coloured, so bare cloth (white) and the black stage stand apart.
      const colors: [string, string] = ['#f2c230', '#1f3a8a']
      content.background = { id: 'black' }
      content.base =
        look === 'stripes'
          ? { kind: 'stripes', colors, period: 0.06, angle: 0 }
          : look === 'check'
            ? { kind: 'check', colors, period: 0.08 }
            : look.startsWith('gradient-')
              ? ({ kind: 'gradient', colors, direction: look.slice('gradient-'.length), midpoint: 0.5 } as never)
              : { kind: 'solid', color: '#ffffff' }
      if (look === 'fills') {
        for (const panel of Object.keys(content.panels)) {
          ;(content.panels as Record<string, { layers: unknown[] }>)[panel]!.layers = [
            { id: `fill-${panel}`, kind: 'fill', visible: true, opacity: 1, source: { pattern: 'stripes', colors }, tile: 0.15, rotation: 0 },
          ]
        }
      }
      const created = await createOwnedDesign({ request: { mutationKey: crypto.randomUUID(), title: `${id} ${look}`, content: content as never } })
      if (!created.ok) throw new Error(`create failed: ${created.message}`)
      return { designId: created.data.designId, version: content.template.version }
    },
    { id, version, look },
  )
}

async function openDesign({ page, designId }: { page: Page; designId: string }) {
  await page.goto(`/create?cloud=${designId}&step=design`)
  await expect(page.getByRole('status').filter({ hasText: 'Saved at' })).toBeVisible({ timeout: 60_000 })
  await page.waitForTimeout(2_000)
}

async function look({ page, preset }: { page: Page; preset: Preset }) {
  await page.evaluate(async (cameraPreset) => {
    const { useEditorStore } = await import('/src/lib/editor-store.ts')
    useEditorStore.getState().setCameraPreset({ cameraPreset: cameraPreset as never })
  }, preset)
  await page.waitForTimeout(1_500)
  await stageStill({ page }).catch(() => undefined)
}

/** The stage with nothing laid over it: the studio's white buttons over the canvas would count as bare cloth. */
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

type Reading = {
  /** Lit cloth with no colour: the share of the garment on screen. */
  bareShare: number
  printed: number
  /** Per print panel seen: pixels of each stripe's colour. */
  panels: Record<string, { yellow: number; navy: number }>
  /** The garment's own box, as a 24 × 24 grid of average colours. */
  grid: number[][]
}

/** What the stage shows: bare and printed cloth, and each print panel's colours (`flvPanelPointAt` names the panel under a point). */
async function read({ page }: { page: Page }): Promise<Reading & { png: Buffer }> {
  const png = await stageShot({ page })
  const reading = await page.locator(STUDIO_STAGE).evaluate(async (node, data) => {
    type Probe = (clientX: number, clientY: number) => { panel: string } | null
    const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt
    const rect = node.getBoundingClientRect()
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const { width, height } = image
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(image, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, width, height)
    let [bare, printed] = [0, 0]
    let [x0, x1, y0, y1] = [width, 0, height, 0]

    for (let index = 0; index < width * height; index += 1) {
      const [x, y] = [index % width, Math.floor(index / width)]
      // The stage's own edge: on a phone its last column is half the page behind it.
      if (Math.min(x, y, width - 1 - x, height - 1 - y) < 2) continue
      const [r, g, b] = [pixels[index * 4]!, pixels[index * 4 + 1]!, pixels[index * 4 + 2]!]
      const coloured = Math.max(r, g, b) - Math.min(r, g, b) >= 32
      if (!coloured && (r + g + b) / 3 <= 105) continue
      if (coloured) printed += 1
      else bare += 1
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }

    const panels: Record<string, { yellow: number; navy: number }> = {}
    for (let y = y0; y <= y1; y += 4) {
      for (let x = x0; x <= x1; x += 4) {
        const panel = probe?.(rect.left + ((x + 0.5) / width) * rect.width, rect.top + ((y + 0.5) / height) * rect.height)?.panel
        if (!panel) continue
        const [r, b] = [pixels[(y * width + x) * 4]!, pixels[(y * width + x) * 4 + 2]!]
        const seen = (panels[panel] ??= { yellow: 0, navy: 0 })
        if (b > r + 20) seen.navy += 1
        else if (r > b + 40) seen.yellow += 1
      }
    }

    const CELLS = 24
    const grid = Array.from({ length: CELLS * CELLS }, (_, cell) => {
      const sum = [0, 0, 0, 0]
      const [left, top] = [x0 + ((cell % CELLS) / CELLS) * (x1 - x0), y0 + (Math.floor(cell / CELLS) / CELLS) * (y1 - y0)]
      for (let y = Math.floor(top); y < top + (y1 - y0) / CELLS; y += 1) {
        for (let x = Math.floor(left); x < left + (x1 - x0) / CELLS; x += 1) {
          for (let k = 0; k < 3; k += 1) sum[k]! += pixels[(y * width + x) * 4 + k]!
          sum[3]! += 1
        }
      }
      return sum.slice(0, 3).map((value) => Math.round(value / Math.max(1, sum[3]!)))
    })
    return { bareShare: bare / Math.max(1, bare + printed), printed, panels, grid }
  }, png.toString('base64'))
  return { ...reading, png }
}

/**
 * How far the sleeve's stripes are from the body's near the top of the
 * shoulder, seen from the side, as `zip-jacket.spec.ts` measures it: in each
 * column of the screen, the distance up the body to its stripe's edge and
 * down the sleeve to its stripe's, from the seam between them. Unbroken
 * stripes add up to one band (or two, if an edge falls on the seam); `off` is
 * what is left over, in bands. The middle of the topmost crossings.
 */
async function shoulderSeam({ page, sleeve }: { page: Page; sleeve: 'left' | 'right' }) {
  const png = (await stageShot({ page })).toString('base64')
  return page.locator(STUDIO_STAGE).evaluate(
    async (node, { data, sleeve }) => {
      type Probe = (clientX: number, clientY: number) => { panel: string } | null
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
      const edge = ({ clientX, from, step }: { clientX: number; from: number; step: number }) => {
        const start = colour(clientX, from)
        if (start === 'other') return null
        for (let at = from; at > rect.top && at < rect.bottom; at += step) {
          const here = colour(clientX, at)
          if (here !== start && here !== 'other') return { at, colour: start }
        }
        return null
      }
      const isBody = (panel?: string) => panel === 'front' || panel === 'back'
      const step = 3
      const crossings: Array<{ y: number; off: number }> = []
      // By half a point: a long garment on a phone has few columns over its shoulder.
      for (let clientX = rect.left; clientX < rect.right; clientX += 0.5) {
        let above = probe(clientX, rect.top)
        for (let clientY = rect.top + step; clientY < rect.bottom; clientY += step) {
          const here = probe(clientX, clientY)
          if (isBody(above?.panel) && here?.panel === sleeve) {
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
              const run = (down.at - up.at) / (up.at - beyond.at)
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

/**
 * How sharply a two-colour blend changes where the sleeve meets the body,
 * seen from the side: in each column of the screen that crosses from the
 * body onto the sleeve, the blend's share (0 the yellow, 1 the navy, read
 * from the blue's part of a pixel, so shading doesn't move it) 4 px above
 * the seam on the body and 4 px below it on the sleeve. `step` is the
 * middle of their differences over the topmost crossings, `along` the
 * same over 8 px of the body just above, for scale.
 */
async function seamStep({ page, sleeve }: { page: Page; sleeve: 'left' | 'right' }) {
  const png = (await stageShot({ page })).toString('base64')
  return page.locator(STUDIO_STAGE).evaluate(
    async (node, { data, sleeve }) => {
      type Probe = (clientX: number, clientY: number) => { panel: string } | null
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
      // #f2c230 and #1f3a8a: the blue's part of each.
      const [yellow, navy] = [48 / (242 + 194 + 48), 138 / (31 + 58 + 138)]
      const share = (clientX: number, clientY: number) => {
        const x = Math.round(((clientX - rect.left) / rect.width) * image.width)
        const y = Math.round(((clientY - rect.top) / rect.height) * image.height)
        const at = (y * image.width + x) * 4
        const [r, g, b] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!]
        if (r + g + b < 60) return null
        return (b / (r + g + b) - yellow) / (navy - yellow)
      }
      const isBody = (panel?: string) => panel === 'front' || panel === 'back'
      const step = 3
      const crossings: Array<{ y: number; step: number; along: number }> = []
      for (let clientX = rect.left; clientX < rect.right; clientX += 0.5) {
        let above = probe(clientX, rect.top)
        for (let clientY = rect.top + step; clientY < rect.bottom; clientY += step) {
          const here = probe(clientX, clientY)
          if (isBody(above?.panel) && here?.panel === sleeve) {
            let [body, cap] = [clientY - step, clientY]
            while (cap - body > 0.25) {
              const middle = (body + cap) / 2
              if (probe(clientX, middle)?.panel === sleeve) cap = middle
              else body = middle
            }
            const [onBody, further, onSleeve] = [share(clientX, cap - 4), share(clientX, cap - 12), share(clientX, cap + 4)]
            if (isBody(probe(clientX, cap - 12)?.panel) && probe(clientX, cap + 4)?.panel === sleeve && onBody !== null && further !== null && onSleeve !== null) {
              crossings.push({ y: cap, step: Math.abs(onSleeve - onBody), along: Math.abs(onBody - further) })
            }
          }
          above = here
        }
      }
      crossings.sort((a, b) => a.y - b.y)
      const top = crossings.slice(0, Math.max(6, Math.round(crossings.length * 0.25)))
      const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? null
      return { count: crossings.length, top: top.length, step: middle(top.map((crossing) => crossing.step)), along: middle(top.map((crossing) => crossing.along)) }
    },
    { data: png, sleeve },
  )
}

const attach = ({ testInfo, name, body }: { testInfo: TestInfo; name: string; body: Buffer }) => testInfo.attach(name, { body, contentType: 'image/png' })

/** The size a picture was taken at: the preview run's projects show the same pages as the plain ones. */
const sizeOf = (testInfo: TestInfo) => (testInfo.project.name.endsWith('touch') ? 'touch' : testInfo.project.name === 'ipad' ? 'ipad' : 'desktop')

export function describeGarmentPrint({
  id,
  name,
  bare = {},
  seamOff = 0.45,
  versions = { before: 1, after: 2 },
  models = { before: `/models/${id}.glb`, after: `/models/${id}-v2.glb` },
  gradients,
}: GarmentPrint) {
  const emails: string[] = []
  const { before: BEFORE, after: AFTER } = versions

  test.afterAll(async () => {
    await deleteAccounts({ emails })
  })

  async function enter({ page, label }: { page: Page; label: string }) {
    const email = newEmail({ label: `${id}-${label}` })
    emails.push(email)
    await signIn({ page, email })
  }

  // These build their designs with the app's own modules, so they run on the dev server (docs/e2e.md).
  test(`a new ${name}: a stripe covers the body and both sleeves, and meets itself at the shoulders`, { tag: '@dev-server' }, async ({ page }, testInfo) => {
    test.setTimeout(6 * 60_000)
    await enter({ page, label: 'print' })
    const fills = await createDesign({ page, id, look: 'fills' })
    const stripes = await createDesign({ page, id, look: 'stripes' })
    expect(fills.version).toBe(AFTER)

    // A stripe fill on every side of white cloth: what shows white is bare.
    await openDesign({ page, designId: fills.designId })
    for (const preset of PRESETS) {
      await look({ page, preset })
      const seen = await read({ page })
      await attach({ testInfo, name: `fills ${preset}`, body: seen.png })
      await testInfo.attach(`reading ${preset}`, { body: JSON.stringify({ bareShare: seen.bareShare, panels: seen.panels }), contentType: 'application/json' })
      expect(seen.printed, preset).toBeGreaterThan(2_000)
      expect.soft(seen.bareShare, `${preset}: bare cloth`).toBeLessThan(bare[preset] ?? 0.015)
      // The body and the sleeves this side shows each wear both colours of the stripe.
      const shown = { front: ['front', 'left', 'right'], back: ['back', 'left', 'right'], left: ['left'], right: ['right'], threeQuarter: ['front'] }[preset]
      for (const panel of shown) {
        expect.soft(seen.panels[panel]?.yellow ?? 0, `${preset}: ${panel} yellow`).toBeGreaterThan(15)
        expect.soft(seen.panels[panel]?.navy ?? 0, `${preset}: ${panel} navy`).toBeGreaterThan(15)
      }
    }

    // A base stripe runs on from the body to each sleeve (render side `left` is the wearer's right sleeve).
    await openDesign({ page, designId: stripes.designId })
    for (const sleeve of ['left', 'right'] as const) {
      await look({ page, preset: sleeve })
      const seam = await shoulderSeam({ page, sleeve })
      await attach({ testInfo, name: `stripes ${sleeve}`, body: await stageShot({ page }) })
      await testInfo.attach(`shoulder ${sleeve}`, { body: JSON.stringify(seam), contentType: 'application/json' })
      expect(seam, sleeve).not.toBeNull()
      expect.soft(seam!.top, sleeve).toBeGreaterThanOrEqual(6)
      expect.soft(seam!.off!, sleeve).toBeLessThan(seamOff)
    }
  })

  if (gradients) {
    test(`a two-colour blend on a new ${name} runs on from the body into each sleeve, top to bottom and left to right`, { tag: '@dev-server' }, async ({ page }, testInfo) => {
      test.setTimeout(6 * 60_000)
      await enter({ page, label: 'blend' })
      const readings: Record<string, { step: number | null } | null> = {}
      for (const version of [BEFORE, AFTER]) {
        for (const direction of ['down', 'right'] as const) {
          const { designId } = await createDesign({ page, id, version, look: `gradient-${direction}` })
          await openDesign({ page, designId })
          for (const sleeve of ['left', 'right'] as const) {
            await look({ page, preset: sleeve })
            const seam = await seamStep({ page, sleeve })
            readings[`@${version} ${direction} ${sleeve}`] = seam
            await attach({ testInfo, name: `blend @${version} ${direction} ${sleeve}`, body: await stageShot({ page }) })
            expect(seam, `@${version} ${direction} ${sleeve}`).not.toBeNull()
            expect.soft(seam!.top, `@${version} ${direction} ${sleeve}`).toBeGreaterThanOrEqual(6)
            // The version before hangs its sleeves from an estimate: read, not held to it.
            if (version === AFTER && direction === 'down') expect.soft(seam!.step!, `@${version} ${direction} ${sleeve}: step at the seam`).toBeLessThan(gradients.most)
            if (version === AFTER && direction === 'right') {
              expect.soft(seam!.step!, `@${version} ${direction} ${sleeve}: no worse than @${BEFORE}`).toBeLessThanOrEqual((readings[`@${BEFORE} ${direction} ${sleeve}`]?.step ?? 1) + 0.03)
            }
          }
        }
      }
      await testInfo.attach('blend at the sleeve seams', { body: JSON.stringify(readings, null, 2), contentType: 'application/json' })
    })
  }

  test(`a ${name} saved on its first model keeps that model and its look, and is offered the new one`, { tag: '@dev-server' }, async ({ page }, testInfo) => {
    test.setTimeout(4 * 60_000)
    await enter({ page, label: 'saved' })
    const content = JSON.parse(await readFile(`${FIXTURES}${id}-v${BEFORE}.json`, 'utf8')) as { template: { id: string; version: number } }
    const designId = await page.evaluate(
      async ({ content, title }) => {
        const { createOwnedDesign } = await import('/src/lib/flp-api/client.ts')
        const created = await createOwnedDesign({ request: { mutationKey: crypto.randomUUID(), title, content: content as never } })
        if (!created.ok) throw new Error(`create failed: ${created.message}`)
        return created.data.designId
      },
      { content, title: `${name} saved on version ${BEFORE}` },
    )
    const loaded: string[] = []
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (path.startsWith('/models/')) loaded.push(path)
    })
    await openDesign({ page, designId })

    // The offer of the new version takes room from the stage, and before there was one it had none: out of the way while the two are compared.
    const offer = page.getByRole('status', { includeHidden: true }).filter({ hasText: `earlier ${name}` })
    if (!WRITE_GOLDEN) {
      await expect(offer).toBeVisible()
      await offer.evaluate((node) => ((node as HTMLElement).style.display = 'none'))
    }

    const golden = `${FIXTURES}${id}-v${BEFORE}.${sizeOf(testInfo)}.golden.json`
    const grids: Record<string, number[][]> = {}
    for (const preset of ['front', 'back', 'left'] as const) {
      await look({ page, preset })
      const seen = await read({ page })
      await attach({ testInfo, name: `saved ${preset}`, body: seen.png })
      grids[preset] = seen.grid
    }
    if (WRITE_GOLDEN) {
      await writeFile(golden, `{\n${Object.entries(grids).map(([preset, grid]) => `  ${JSON.stringify(preset)}: ${JSON.stringify(grid)}`).join(',\n')}\n}\n`)
      return
    }
    expect(existsSync(golden), golden).toBe(true)
    const before = JSON.parse(await readFile(golden, 'utf8')) as typeof grids
    for (const [preset, grid] of Object.entries(grids)) {
      // Another machine's WebGL rounds edges its own way, so a cell may differ a little; the exact print is
      // held by `atlas-goldens.test.ts`, the model and its print space by `glb-templates` and `print-space-sleeves`.
      const off = grid.map((cell, at) => Math.max(...cell.map((value, k) => Math.abs(value - before[preset]![at]![k]!))))
      expect.soft(off.filter((value) => value > 40).length / off.length, `${preset}: cells that changed`).toBeLessThan(0.03)
      expect.soft(off.reduce((sum, value) => sum + value, 0) / off.length, `${preset}: mean change`).toBeLessThan(8)
    }

    expect(loaded).toContain(models.before)
    // The model the stage wears. (Every request would do for most garments, but the studio's blank starting
    // design, before the saved one arrives, is a new T-shirt on the current model.)
    expect(await page.evaluate(async () => (await import('/src/lib/editor-store.ts')).useEditorStore.getState().document.modelSrc)).toBe(models.before)
    if (id !== 'tee-crew-short') expect(loaded).not.toContain(models.after)
    const template = () => page.evaluate(async () => (await import('/src/lib/editor-store.ts')).getCanonicalDocument().template)
    expect(await template()).toEqual({ id, version: BEFORE })

    // Offered the new one, which it moves to only when asked.
    await offer.evaluate((node) => ((node as HTMLElement).style.display = ''))
    await offer.getByRole('button', { name: `Use the new ${name}` }).click()
    await expect.poll(template).toEqual({ id, version: AFTER })
  })

  test(`evidence stills of the ${name}: stripe and check, before and after`, { tag: '@dev-server' }, async ({ page }, testInfo) => {
    test.skip(!EVIDENCE, 'stills only (GARMENT_PRINT_EVIDENCE=<dir>)')
    test.setTimeout(10 * 60_000)
    await enter({ page, label: 'stills' })

    for (const [when, version] of [
      ['before', BEFORE],
      ['after', AFTER],
    ] as const) {
      const out = `${EVIDENCE}/${when}/${sizeOf(testInfo)}`
      await mkdir(out, { recursive: true })
      for (const pattern of ['stripes', 'check', ...(gradients ? (['gradient-down', 'gradient-right'] as const) : [])] as const) {
        const { designId } = await createDesign({ page, id, version, look: pattern })
        await openDesign({ page, designId })
        for (const preset of ['front', 'back', 'left', 'threeQuarter'] as const) {
          await look({ page, preset })
          await writeFile(`${out}/${pattern}-${preset}.png`, await stageShot({ page }))
        }
        if (sizeOf(testInfo) !== 'desktop') continue
        // Close up on the shoulder, where the sleeve is sewn on.
        await look({ page, preset: 'left' })
        const stage = (await page.locator(STUDIO_STAGE).boundingBox())!
        await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height * 0.35)
        for (let turn = 0; turn < 8; turn += 1) await page.mouse.wheel(0, -240)
        await page.waitForTimeout(1_500)
        await writeFile(`${out}/${pattern}-sleeve-seam.png`, await stageShot({ page }))
        if (when === 'before' || pattern !== 'check') continue
        // Pattern mode: the same garment, sewn from its pieces.
        await openDesign({ page, designId })
        const sewn = await page.evaluate(async () => (await import('/src/lib/editor-store.ts')).useEditorStore.getState().enablePattern())
        expect(sewn, 'Pattern mode turns on').toBe(true)
        await page.waitForTimeout(3_000)
        await expect(page.getByText(/Draping|couldn’t be draped/)).toHaveCount(0, { timeout: 90_000 })
        for (const preset of ['front', 'left'] as const) {
          await look({ page, preset })
          await writeFile(`${out}/pattern-mode-${preset}.png`, await stageShot({ page }))
        }
      }
    }
  })
}
