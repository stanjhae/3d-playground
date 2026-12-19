import { type Page, expect, test } from '@playwright/test'

import { type PlaceableLayer, canvasLayerFrame } from '../src/lib/layer-hit'
import { INK_COLORS } from '../src/lib/paint-colors'
import { SELECTION_COLOR } from '../src/lib/selection-chrome'
import { currentTemplateFor } from '../src/lib/template-manifest'
import { deleteAccounts, drawStroke, expectSaved, focusSide, newEmail, newTeePanelAspect, panelCanvas, showAllSides, showPanels, signIn, chooseTool, graphicTile, openLayerMenu, createTee } from './helpers'

/**
 * What the editor's controls do on screen, not only in the saved document
 * (R03, R05, R06, R14). Each check reads the 2D panel's own pixels.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type Panel = 'Front' | 'Back' | 'Right sleeve' | 'Left sleeve'
type Stroke = { color: string; width: number; opacity: number }
type Layer = {
  id: string
  kind: string
  x: number
  y: number
  scale: number
  scaleY?: number
  rotation: number
  color?: string
  content?: string
  face?: string
  curve?: number
  aspect?: number
  strokes?: Stroke[]
}
type Head = { seq: number; content: { panels: Record<string, { layers: Layer[] }> } }

const PANEL_KEY: Record<Panel, string> = { Front: 'front', Back: 'back', 'Right sleeve': 'right', 'Left sleeve': 'left' }
const PANELS = Object.keys(PANEL_KEY) as Panel[]
const color = (name: string) => INK_COLORS.find((ink) => ink.name === name)!.value

async function openDesign({ page, label, tech = true }: { page: Page; label: string; tech?: boolean }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  if (tech) {
    await chooseTool({ page, tool: 'Graphics' })
  }
}

async function savedHead({ page }: { page: Page }): Promise<Head> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head
  }, designId)
}

async function layers({ page, panel = 'Front', kind }: { page: Page; panel?: Panel; kind: string }) {
  return (await savedHead({ page })).content.panels[PANEL_KEY[panel]]!.layers.filter((layer) => layer.kind === kind)
}

/** Waits until the saved document says what the screen should already show. */
function saved<T>({ read, timeout = 20_000 }: { read: () => Promise<T>; timeout?: number }) {
  return expect.poll(read, { timeout })
}

/** Makes `panel` active by pressing an empty corner of it. */
async function activate({ page, panel }: { page: Page; panel: Panel }) {
  await focusSide({ page, panel })
  const box = (await panelCanvas({ page, panel }).boundingBox())!
  await page.mouse.click(box.x + 4, box.y + 4)
  await expect(panelCanvas({ page, panel })).toHaveAttribute('aria-label', /, active$/)
}

async function addWord({ page, word }: { page: Page; word: string }) {
  await chooseTool({ page, tool: 'Text' })
  const another = page.getByRole('button', { name: 'Another word', exact: true })
  if (await another.isEnabled()) await another.click()
  const type = page.getByPlaceholder('Your text')
  await type.fill(word)
  await type.press('Enter')
}

/**
 * How the panel's pixels look: changed from the paper colour, matching
 * `match`, and the darkest along the middle row the strokes cross (the side's
 * outline runs along its edges and would always be darkest).
 */
async function panelPixels({ page, panel, match }: { page: Page; panel: Panel; match?: string }) {
  return panelCanvas({ page, panel }).evaluate((node, hex) => {
    const canvas = node as HTMLCanvasElement
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    const paper = [data[0]!, data[1]!, data[2]!]
    const wanted = hex ? [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) : null
    let [changed, matching, darkest] = [0, 0, 255]

    for (let at = 0; at < data.length; at += 4) {
      const rgb = [data[at]!, data[at + 1]!, data[at + 2]!]
      const x = (at / 4) % canvas.width
      const y = Math.floor(at / 4 / canvas.width)
      const inBand = x > canvas.width * 0.35 && x < canvas.width * 0.65 && y > canvas.height * 0.45 && y < canvas.height * 0.55
      changed += rgb.some((value, index) => Math.abs(value - paper[index]!) > 12) ? 1 : 0
      matching += wanted && rgb.every((value, index) => Math.abs(value - wanted[index]!) < 12) ? 1 : 0
      darkest = inBand ? Math.min(darkest, (rgb[0]! + rgb[1]! + rgb[2]!) / 3) : darkest
    }

    return { changed, matching, darkest, picture: canvas.toDataURL() }
  }, match)
}

/** Where a selected layer's handles are drawn, in canvas pixels and on screen. */
async function handles({ page, layer, panel = 'Front' }: { page: Page; layer: Layer; panel?: Panel }) {
  const locator = panelCanvas({ page, panel })
  const box = (await locator.boundingBox())!
  const size = await locator.evaluate((node) => ({ width: (node as HTMLCanvasElement).width, height: (node as HTMLCanvasElement).height }))
  // The panel draws an uploaded image as the editor's own "graphic" kind.
  const kind = layer.kind === 'image' ? 'graphic' : layer.kind
  // As the app projects it: a template-built garment's surface carries its own atlas rectangle.
  const region = Object.values(currentTemplateFor({ templateId: 'tee-crew-short' }).regions).find((entry) => entry.renderPanel === PANEL_KEY[panel])!
  const surface = { ...region.surface, uv: { ...region.uv } }
  const frame = canvasLayerFrame({ layer: { ...layer, kind, surface, panel: PANEL_KEY[panel] } as unknown as PlaceableLayer, ...size })
  // The rotate handle and corners as drawn (`data-selection-frame`, CSS px from the canvas's corner), when the layer is picked.
  const drawn = await locator.getAttribute('data-selection-frame')
  const css = drawn ? (JSON.parse(drawn) as { corners: number[][]; rotate: number[] }) : null
  const toPixels = ([x, y]: number[]) => ({ x: (x! / box.width) * size.width, y: (y! / box.height) * size.height })
  const bottomRight = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
  const nearest = (points: { x: number; y: number }[], to: { x: number; y: number }) =>
    points.reduce((a, b) => (Math.hypot(b.x - to.x, b.y - to.y) < Math.hypot(a.x - to.x, a.y - to.y) ? b : a))
  const pixels = {
    body: { x: frame.x, y: frame.y },
    scale: css ? nearest(css.corners.map(toPixels), bottomRight) : bottomRight,
    rotate: css ? toPixels(css.rotate) : { x: frame.x, y: frame.y - frame.height / 2 - frame.rotateGap },
    // Mid-edge handles (stretch one side); unturned layers only.
    right: { x: frame.x + frame.width / 2, y: frame.y },
    top: { x: frame.x, y: frame.y - frame.height / 2 },
  }
  const screen = (point: { x: number; y: number }) => ({
    x: box.x + (point.x / size.width) * box.width,
    y: box.y + (point.y / size.height) * box.height,
  })
  return {
    pixels,
    body: screen(pixels.body),
    scale: screen(pixels.scale),
    rotate: screen(pixels.rotate),
    right: screen(pixels.right),
    top: screen(pixels.top),
  }
}

/** Whether the selection colour is drawn within `reach` canvas px of `point` (a handle's ring). */
async function selectionNear({ page, panel = 'Front', point, reach = 8 }: { page: Page; panel?: Panel; point: { x: number; y: number }; reach?: number }) {
  const selection = [1, 3, 5].map((index) => Number.parseInt(SELECTION_COLOR.slice(index, index + 2), 16))
  return panelCanvas({ page, panel }).evaluate(
    (node, { at, reach, selection }) => {
      const data = (node as HTMLCanvasElement).getContext('2d')!.getImageData(Math.round(at.x - reach), Math.round(at.y - reach), reach * 2 + 1, reach * 2 + 1).data
      for (let index = 0; index < data.length; index += 4) {
        if ([0, 1, 2].every((channel) => Math.abs(data[index + channel]! - selection[channel]!) < 12)) {
          return true
        }
      }
      return false
    },
    { at: point, reach, selection },
  )
}

async function drag({ page, from, to }: { page: Page; from: { x: number; y: number }; to: { x: number; y: number } }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 10 })
  await page.mouse.up()
}

test('graphics and words can be added on all four panels, and each panel shows them', async ({ page }) => {
  test.setTimeout(180_000)
  await openDesign({ page, label: 'allpanels' })

  for (const panel of PANELS) {
    await activate({ page, panel })
    const before = await panelPixels({ page, panel })
    await addWord({ page, word: 'ALL' })
    await chooseTool({ page, tool: 'Graphics' })
    await graphicTile({ page, label: 'Simple Cross' }).click()
    await expect.poll(async () => (await panelPixels({ page, panel })).picture, panel).not.toBe(before.picture)
    await saved({
      read: async () => [(await layers({ page, panel, kind: 'text' })).length, (await layers({ page, panel, kind: 'image' })).length],
    }).toEqual([1, 1])
  }
})

test('both bundled faces are available, load from this site and draw differently', async ({ page }) => {
  test.setTimeout(120_000)
  const external: string[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'font' && new URL(request.url()).origin !== new URL(page.url()).origin) {
      external.push(request.url())
    }
  })
  await openDesign({ page, label: 'faces' })
  await addWord({ page, word: 'FACE' })
  // A new word starts in the bold condensed face (beginner audit, 10 Dec).
  await saved({ read: async () => (await layers({ page, kind: 'text' }))[0]?.face }).toBe('condensed')
  await page.getByRole('button', { name: 'Serif', exact: true }).click()
  await saved({ read: async () => (await layers({ page, kind: 'text' }))[0]?.face }).toBe('display')
  const display = await panelPixels({ page, panel: 'Front' })

  await page.getByRole('button', { name: 'Sans', exact: true }).click()
  await saved({ read: async () => (await layers({ page, kind: 'text' }))[0]?.face }).toBe('sans')
  await expect.poll(async () => (await panelPixels({ page, panel: 'Front' })).picture).not.toBe(display.picture)
  expect(
    // At the weight words are drawn on the garment (text-faces.ts).
    await page.evaluate(() => ['Cormorant Garamond', 'Outfit'].map((family) => document.fonts.check(`600 24px "${family}"`))),
  ).toEqual([true, true])
  expect(external).toEqual([])
})

test('a word takes any font, any colour, and bends along an arc', async ({ page }) => {
  // Tester, 22 Nov: more fonts, more colours, and text in a circle or along an arc.
  test.setTimeout(150_000)
  const email = newEmail({ label: 'word-arc' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  // A new design opens on Draw already; the address says so either way.
  const url = new URL(page.url())
  url.searchParams.set('step', 'design')
  await page.goto(url.toString())
  await expectSaved({ page })
  await addWord({ page, word: 'CLUB' })
  const word = async () => (await layers({ page, kind: 'text' }))[0]

  const fonts = page.getByRole('group', { name: 'Font' })
  await expect(fonts.getByRole('button')).toHaveCount(8)
  await fonts.getByRole('button', { name: 'Script', exact: true }).click()
  await saved({ read: async () => (await word())?.face }).toBe('script')

  // Any colour, not only the swatches: the hex code waits behind its toggle (client photos 7, 8).
  await page.getByRole('button', { name: 'Word colour: hex code' }).click()
  const hex = page.getByRole('textbox', { name: 'Word colour: hex' })
  await hex.fill('#2a7f62')
  await hex.press('Enter')
  await saved({ read: async () => (await word())?.color }).toBe('#2a7f62')

  const straight = await panelPixels({ page, panel: 'Front' })
  const arc = page.getByRole('slider', { name: /^Arc of / })
  await arc.focus()
  await arc.press('ArrowRight')
  await arc.press('ArrowRight')
  await saved({ read: async () => (await word())?.curve }).toBeCloseTo(0.1, 2)
  await arc.fill('0.5')
  await arc.press('ArrowRight')
  await saved({ read: async () => (await word())?.curve }).toBeCloseTo(0.55, 2)
  await expect.poll(async () => (await panelPixels({ page, panel: 'Front' })).picture).not.toBe(straight.picture)

  // Straight again: the field goes from the design.
  await page.getByRole('button', { name: 'Straight', exact: true }).click()
  await saved({ read: async () => 'curve' in ((await word()) ?? { curve: 0 }) }).toBe(false)
})

test('a word takes the chosen colour, in the design and on the panel', async ({ page }) => {
  test.setTimeout(120_000)
  await openDesign({ page, label: 'wordcolour' })
  await addWord({ page, word: 'WWWW' })
  await saved({ read: async () => (await layers({ page, kind: 'text' })).length }).toBe(1)
  // The red selection outline blends with the dark word's edge into a few
  // oxblood-ish pixels, so count from what's there before the colour changes.
  const before = (await panelPixels({ page, panel: 'Front', match: color('Oxblood') })).matching

  await page.getByRole('button', { name: 'Oxblood' }).last().click()
  await saved({ read: async () => (await layers({ page, kind: 'text' }))[0]?.color }).toBe(color('Oxblood'))
  await expect.poll(async () => (await panelPixels({ page, panel: 'Front', match: color('Oxblood') })).matching).toBeGreaterThan(before + 20)
})

test('the move, resize and rotate handles show on the selected layer and do their job', async ({ page }) => {
  test.setTimeout(150_000)
  await openDesign({ page, label: 'handles' })
  await chooseTool({ page, tool: 'Graphics' })
  await graphicTile({ page, label: 'Simple Cross' }).click()
  await saved({ read: async () => (await layers({ page, kind: 'image' })).length }).toBe(1)
  const start = (await layers({ page, kind: 'image' }))[0]!
  const at = await handles({ page, layer: start })

  // Each handle is drawn in the selection colour (a white dot in a selection-coloured ring).
  for (const point of [at.pixels.scale, at.pixels.rotate]) {
    expect(await selectionNear({ page, point })).toBe(true)
  }

  await drag({ page, from: at.scale, to: { x: at.scale.x + 30, y: at.scale.y + 30 } })
  await saved({ read: async () => (await layers({ page, kind: 'image' }))[0]!.scale }).toBeGreaterThan(start.scale)

  const resized = (await layers({ page, kind: 'image' }))[0]!
  const after = await handles({ page, layer: resized })
  await drag({ page, from: after.rotate, to: { x: after.rotate.x + 60, y: after.rotate.y + 30 } })
  await saved({ read: async () => (await layers({ page, kind: 'image' }))[0]!.rotation }).not.toBe(resized.rotation)

  const turned = (await layers({ page, kind: 'image' }))[0]!
  await drag({ page, from: after.body, to: { x: after.body.x - 25, y: after.body.y + 20 } })
  await saved({ read: async () => (await layers({ page, kind: 'image' }))[0]!.x }).not.toBe(turned.x)
  expect((await layers({ page, kind: 'image' }))[0]!.scale).toBe(turned.scale)
})

test('the corner scales an image on both sides together; an edge stretches only its own side', async ({ page }) => {
  test.setTimeout(150_000)
  await openDesign({ page, label: 'uniform' })
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 200
    canvas.height = 100
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ff00ff'
    context.fillRect(0, 0, 200, 100)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), 'image/png'))
    return btoa(Array.from(new Uint8Array(await blob.arrayBuffer()), (byte) => String.fromCharCode(byte)).join(''))
  })
  await chooseTool({ page, tool: 'Upload' })
  await page.locator('input[type="file"]').setInputFiles({ name: 'wide.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') })
  await saved({ read: async () => (await layers({ page, kind: 'image' })).length, timeout: 30_000 }).toBe(1)

  const magentaBox = () =>
    panelCanvas({ page, panel: 'Front' }).evaluate((node) => {
      const canvas = node as HTMLCanvasElement
      const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      let [left, right, top, bottom] = [width, -1, height, -1]

      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const at = (y * width + x) * 4

          // Magenta, plain or under the off-garment shading (about 214, 5, 215).
          if (data[at]! > 200 && data[at + 1]! < 20 && data[at + 2]! > 200) {
            left = Math.min(left, x)
            right = Math.max(right, x)
            top = Math.min(top, y)
            bottom = Math.max(bottom, y)
          }
        }
      }

      return { left, right, top, bottom, width: right - left + 1, height: bottom - top + 1 }
    })
  await expect.poll(async () => (await magentaBox()).width).toBeGreaterThan(5)
  const small = await magentaBox()
  const start = (await layers({ page, kind: 'image' }))[0]!
  const at = await handles({ page, layer: start })
  // Small enough that the image stays inside the panel and isn't clipped.
  await drag({ page, from: at.scale, to: { x: at.scale.x + 14, y: at.scale.y + 7 } })
  await saved({ read: async () => (await layers({ page, kind: 'image' }))[0]!.scale }).toBeGreaterThan(start.scale)
  const large = await magentaBox()

  expect(large.width).toBeGreaterThan(small.width)
  expect(large.width / large.height).toBeGreaterThan((small.width / small.height) * 0.95)
  expect(large.width / large.height).toBeLessThan((small.width / small.height) * 1.05)
  const uniform = (await layers({ page, kind: 'image' }))[0]!
  expect(uniform.aspect).toBe(2)
  // The corner keeps it uniform: no stretch is stored.
  expect(uniform.scaleY).toBeUndefined()

  // The right edge makes it wider only; its left edge stays where it was.
  const edges = await handles({ page, layer: uniform })
  await drag({ page, from: edges.right, to: { x: edges.right.x + 16, y: edges.right.y } })
  await saved({ read: async () => (await layers({ page, kind: 'image' }))[0]!.scale }).toBeGreaterThan(uniform.scale)
  const wider = (await layers({ page, kind: 'image' }))[0]!
  // The height is stored as it was, so the width alone changed.
  expect(wider.scaleY).toBeCloseTo(uniform.scale, 6)
  expect(wider.x).toBeGreaterThan(uniform.x)
  await expect.poll(async () => (await magentaBox()).width).toBeGreaterThan(large.width + 4)
  const stretched = await magentaBox()
  expect(Math.abs(stretched.left - large.left)).toBeLessThanOrEqual(2)
  expect(Math.abs(stretched.height - large.height)).toBeLessThanOrEqual(2)

  // The top edge makes it taller only; its bottom edge stays.
  const tallHandles = await handles({ page, layer: wider })
  await drag({ page, from: tallHandles.top, to: { x: tallHandles.top.x, y: tallHandles.top.y - 12 } })
  await saved({ read: async () => (await layers({ page, kind: 'image' }))[0]!.scaleY }).toBeGreaterThan(wider.scaleY!)
  const taller = (await layers({ page, kind: 'image' }))[0]!
  expect(taller.scale).toBeCloseTo(wider.scale, 6)
  await expect.poll(async () => (await magentaBox()).height).toBeGreaterThan(stretched.height + 4)
  const tall = await magentaBox()
  expect(Math.abs(tall.bottom - stretched.bottom)).toBeLessThanOrEqual(2)
  expect(Math.abs(tall.width - stretched.width)).toBeLessThanOrEqual(2)

  // Each drag is one undo step.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ControlOrMeta+z')
  await saved({ read: async () => (await layers({ page, kind: 'image' }))[0]!.scaleY }).toBeCloseTo(wider.scaleY!, 6)
})

test('width and height take exact values, together or on their own', async ({ page }) => {
  test.setTimeout(120_000)
  await openDesign({ page, label: 'widthheight' })
  await addWord({ page, word: 'TALL' })
  await saved({ read: async () => (await layers({ page, kind: 'text' })).length }).toBe(1)
  const start = (await layers({ page, kind: 'text' }))[0]!
  const width = page.getByRole('textbox', { name: 'Width, percent' })
  const height = page.getByRole('textbox', { name: 'Height, percent' })
  const keep = page.getByRole('button', { name: 'Keep proportions', exact: true })
  await expect(width).toHaveValue(String(Math.round(start.scale * 1000) / 10))
  await expect(keep).toHaveAttribute('aria-pressed', 'true')

  // With proportions kept, a new width scales the height with it: still uniform.
  await width.fill('20')
  await width.press('Enter')
  await saved({ read: async () => (await layers({ page, kind: 'text' }))[0]!.scale }).toBeCloseTo(0.2, 6)
  expect((await layers({ page, kind: 'text' }))[0]!.scaleY).toBeUndefined()
  await expect(height).toHaveValue('20')

  // On their own, the height changes and the width stays.
  await keep.click()
  await expect(keep).toHaveAttribute('aria-pressed', 'false')
  await height.fill('35')
  await height.press('Enter')
  await saved({ read: async () => (await layers({ page, kind: 'text' }))[0]!.scaleY }).toBeCloseTo(0.35, 6)
  expect((await layers({ page, kind: 'text' }))[0]!.scale).toBeCloseTo(0.2, 6)
  // Arrows step it by one, like the other fields.
  await height.press('ArrowUp')
  await saved({ read: async () => (await layers({ page, kind: 'text' }))[0]!.scaleY }).toBeCloseTo(0.36, 6)

  // Given its width again, it is uniform once more.
  await height.fill('20')
  await height.press('Enter')
  await saved({ read: async () => (await layers({ page, kind: 'text' }))[0]!.scaleY }).toBeUndefined()
})

test('switching panels keeps each layer, its values and the chosen tool settings', async ({ page }) => {
  test.setTimeout(150_000)
  await openDesign({ page, label: 'switching' })
  const x = page.getByRole('textbox', { name: 'Position X, percent of panel' })

  await addWord({ page, word: 'FRONT' })
  await x.fill('70')
  await x.press('Enter')
  await page.getByRole('button', { name: 'Oxblood' }).last().click()
  await saved({ read: async () => (await layers({ page, kind: 'text' }))[0]?.color }).toBe(color('Oxblood'))

  await activate({ page, panel: 'Back' })
  await addWord({ page, word: 'BACK' })
  await x.fill('30')
  await x.press('Enter')
  // The back panel's document is mirrored against what the panel shows.
  await saved({ read: async () => (await layers({ page, panel: 'Back', kind: 'text' }))[0]?.x }).toBeCloseTo(0.7)

  const rail = page.getByRole('complementary', { name: 'Layers' })
  await rail.getByRole('button', { name: /^FRONT/ }).click()
  await expect(x).toHaveValue('70')
  await expect(panelCanvas({ page, panel: 'Front' })).toHaveAttribute('aria-label', /, active$/)
  await expect(page.getByRole('button', { name: 'Oxblood' }).last()).toHaveAttribute('aria-pressed', 'true')

  await rail.getByRole('button', { name: /^BACK/ }).click()
  await expect(x).toHaveValue('30')
  await expect(panelCanvas({ page, panel: 'Back' })).toHaveAttribute('aria-label', /, active$/)

  const head = await savedHead({ page })
  expect(head.content.panels.front!.layers.find((layer) => layer.kind === 'text')).toMatchObject({ content: 'FRONT', color: color('Oxblood') })
  expect(head.content.panels.back!.layers.find((layer) => layer.kind === 'text')).toMatchObject({ content: 'BACK' })
})

test('undo and redo cover add, colour, word, position, order and delete', async ({ page }) => {
  test.setTimeout(240_000)
  await openDesign({ page, label: 'undoall' })
  const press = async (keys: string) => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press(keys)
  }
  const undo = { click: () => press('ControlOrMeta+z') }
  const redo = { click: () => press('ControlOrMeta+Shift+z') }
  const word = async (content: string) => (await layers({ page, kind: 'text' })).find((layer) => layer.content === content)
  const order = async () => (await layers({ page, kind: 'text' })).map((layer) => layer.content).join()

  // Add.
  await addWord({ page, word: 'ONE' })
  await saved({ read: order }).toBe('ONE')
  await undo.click()
  await saved({ read: order }).toBe('')
  await redo.click()
  await saved({ read: order }).toBe('ONE')

  // Colour.
  const inkBefore = (await word('ONE'))!.color
  await page.getByRole('button', { name: 'Oxblood' }).last().click()
  await saved({ read: async () => (await word('ONE'))?.color }).toBe(color('Oxblood'))
  await undo.click()
  await saved({ read: async () => (await word('ONE'))?.color }).toBe(inkBefore)
  await redo.click()
  await saved({ read: async () => (await word('ONE'))?.color }).toBe(color('Oxblood'))

  // Position.
  const x = page.getByRole('textbox', { name: 'Position X, percent of panel' })
  const xBefore = (await word('ONE'))!.x
  await x.fill('75')
  await x.press('Enter')
  await saved({ read: async () => (await word('ONE'))?.x }).toBeCloseTo(0.75)
  await undo.click()
  await saved({ read: async () => (await word('ONE'))?.x }).toBeCloseTo(xBefore)
  await redo.click()
  await saved({ read: async () => (await word('ONE'))?.x }).toBeCloseTo(0.75)

  // The word itself, typed in the box over the panel.
  const at = await handles({ page, layer: (await word('ONE'))! })
  await page.mouse.click(at.body.x, at.body.y)
  const editor = page.locator('textarea:focus')
  await expect(editor).toHaveValue('ONE')
  await editor.fill('EDITED')
  await editor.press('Enter')
  await saved({ read: order }).toBe('EDITED')
  await undo.click()
  await saved({ read: order }).toBe('ONE')
  await redo.click()
  await saved({ read: order }).toBe('EDITED')

  // Order.
  await addWord({ page, word: 'TWO' })
  await saved({ read: order }).toBe('EDITED,TWO')
  const rail = page.getByRole('complementary', { name: 'Layers' })
  await openLayerMenu({ rail, name: /.*TWO/ })
  await page.getByRole('button', { name: /^Move .*TWO.* down/ }).click()
  await saved({ read: order }).toBe('TWO,EDITED')
  await undo.click()
  await saved({ read: order }).toBe('EDITED,TWO')
  await redo.click()
  await saved({ read: order }).toBe('TWO,EDITED')

  // Delete.
  await openLayerMenu({ rail, name: /.*TWO/ })
  await page.getByRole('button', { name: /^Delete .*TWO/ }).click()
  await saved({ read: order }).toBe('EDITED')
  await undo.click()
  await saved({ read: order }).toBe('TWO,EDITED')
  await redo.click()
  await saved({ read: order }).toBe('EDITED')
})

test('brush colour, size and opacity reach the stroke and show on the panel', async ({ page }) => {
  test.setTimeout(180_000)
  await openDesign({ page, label: 'brush', tech: false })
  const stroke = (panel: Panel) => async () => (await layers({ page, panel, kind: 'paint' })).flatMap((layer) => layer.strokes ?? [])[0]

  const draw = async (panel: Panel) => {
    const box = (await panelCanvas({ page, panel }).boundingBox())!
    await drag({
      page,
      from: { x: box.x + box.width * 0.3, y: box.y + box.height * 0.5 },
      to: { x: box.x + box.width * 0.7, y: box.y + box.height * 0.5 },
    })
  }
  await chooseTool({ page, tool: 'Draw' })
  // Every side at once, so each side's pixels can be read side by side.
  await showAllSides({ page })
  const size = page.getByRole('slider', { name: 'Size' })
  const opacity = page.getByRole('slider', { name: 'Opacity' })

  await chooseTool({ page, tool: 'Draw' })
  await page.getByRole('button', { name: 'Oxblood' }).first().click()
  await size.fill('0.06')
  await draw('Front')
  await saved({ read: stroke('Front') }).toMatchObject({ color: color('Oxblood'), opacity: 1 })

  await size.fill('0.01')
  await draw('Back')
  await saved({ read: stroke('Back') }).toMatchObject({ color: color('Oxblood'), opacity: 1 })
  const widths = [(await stroke('Front')())!.width, (await stroke('Back')())!.width]
  expect(widths[0]! / widths[1]!).toBeCloseTo(6, 0)

  await size.fill('0.06')
  await opacity.fill('0.5')
  await draw('Right sleeve')
  await saved({ read: stroke('Right sleeve') }).toMatchObject({ color: color('Oxblood') })
  expect((await stroke('Right sleeve')())!.opacity).toBeCloseTo(0.5, 1)

  await opacity.fill('1')
  await chooseTool({ page, tool: 'Draw' })
  await page.getByRole('button', { name: 'Meadow' }).first().click()
  await size.fill('0.06')
  await draw('Left sleeve')
  await saved({ read: stroke('Left sleeve') }).toMatchObject({ color: color('Meadow') })

  const wide = await panelPixels({ page, panel: 'Front', match: color('Oxblood') })
  const thin = await panelPixels({ page, panel: 'Back', match: color('Oxblood') })
  const faint = await panelPixels({ page, panel: 'Right sleeve', match: color('Oxblood') })
  const green = await panelPixels({ page, panel: 'Left sleeve', match: color('Meadow') })

  expect(wide.matching).toBeGreaterThan(thin.matching * 2)
  expect(thin.matching).toBeGreaterThan(0)
  expect(faint.matching).toBe(0)
  expect(faint.darkest).toBeGreaterThan(wide.darkest + 30)
  expect(green.matching).toBeGreaterThan(0)
})

/** The middle of the oxblood ink in the 3D scene, on screen. */
async function inkOnScene({ page }: { page: Page }) {
  const scene = page.locator('canvas[data-engine]')
  await expect
    .poll(async () => (await scene.boundingBox())?.width ?? 0, { timeout: 20_000 })
    .toBeGreaterThan(0)
  const box = (await scene.boundingBox())!
  let centre: { x: number; y: number } | null = null

  await expect
    .poll(
      async () => {
        const shot = (await scene.screenshot()).toString('base64')
        centre = await page.evaluate(async (data) => {
          const image = new Image()
          image.src = `data:image/png;base64,${data}`
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const context = canvas.getContext('2d')!
          context.drawImage(image, 0, 0)
          const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
          let [count, sumX, sumY] = [0, 0, 0]

          for (let at = 0; at < pixels.length; at += 4) {
            const [red, green, blue] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!]

            if (red > green + 40 && red > blue + 30) {
              const index = at / 4
              count += 1
              sumX += index % image.width
              sumY += Math.floor(index / image.width)
            }
          }

          return count > 10 ? { x: sumX / count / image.width, y: sumY / count / image.height } : null
        }, shot)
        return centre !== null
      },
      { timeout: 20_000 },
    )
    .toBe(true)

  const found = centre as unknown as { x: number; y: number }
  return { x: box.x + found.x * box.width, y: box.y + found.y * box.height }
}

test('on the Preview step a drag turns the tee and adds no ink, and a preset takes it back', async ({ page }) => {
  test.setTimeout(120_000)
  await openDesign({ page, label: 'orbit', tech: false })
  // Ink on the front, so a turn shows even on the plain tee.
  await chooseTool({ page, tool: 'Draw' })
  await page.getByRole('button', { name: 'Oxblood' }).first().click()
  await chooseTool({ page, tool: 'Draw' })
  await page.getByRole('slider', { name: 'Size' }).fill('0.06')
  await drawStroke({ page, panel: 'Front' })
  await saved({ read: async () => (await layers({ page, kind: 'paint' })).flatMap((layer) => layer.strokes ?? []).length }).toBe(1)

  // On the Design step a drag on the tee itself still paints. Where the tee
  // sits in the frame depends on its model, so aim at the ink just drawn.
  const ink = await inkOnScene({ page })
  await drag({
    page,
    from: { x: ink.x - 6, y: ink.y },
    to: { x: ink.x + 6, y: ink.y },
  })
  await saved({
    read: async () => {
      const { panels } = (await savedHead({ page })).content
      return Object.values(panels).flatMap((panel) => panel.layers).flatMap((layer) => layer.strokes ?? []).length
    },
  }).toBe(2)
  await expectSaved({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'preview')
  await page.goto(url.toString())
  const camera = page.getByRole('radiogroup', { name: 'Camera' })
  const scene = page.locator('canvas[data-engine]')
  const settled = async () => {
    await page.waitForTimeout(2_500)
    return (await scene.screenshot()).toString('base64')
  }
  /** Share of pixels that differ visibly between two pictures of the scene. */
  const difference = (one: string, two: string) =>
    page.evaluate(
      async (pictures) => {
        const decoded = await Promise.all(
          pictures.map(async (picture) => {
            const image = new Image()
            image.src = `data:image/png;base64,${picture}`
            await image.decode()
            const canvas = document.createElement('canvas')
            canvas.width = image.width
            canvas.height = image.height
            const context = canvas.getContext('2d')!
            context.drawImage(image, 0, 0)
            return context.getImageData(0, 0, canvas.width, canvas.height).data
          }),
        )
        let differing = 0

        for (let at = 0; at < decoded[0]!.length; at += 4) {
          differing += [0, 1, 2].some((channel) => Math.abs(decoded[0]![at + channel]! - decoded[1]![at + channel]!) > 16) ? 1 : 0
        }

        return differing / (decoded[0]!.length / 4)
      },
      [one, two],
    )

  await camera.getByRole('radio', { name: 'Front', exact: true }).click()
  const front = await settled()
  await camera.getByRole('radio', { name: 'Orbit', exact: true }).click()
  const orbit = await settled()

  const before = await savedHead({ page })
  const box = (await scene.boundingBox())!
  await drag({
    page,
    from: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    to: { x: box.x + box.width / 2 + 160, y: box.y + box.height / 2 },
  })
  const turned = await settled()
  expect(await difference(orbit, turned)).toBeGreaterThan(0.005)
  await expectSaved({ page })
  expect(await savedHead({ page })).toEqual(before)

  await camera.getByRole('radio', { name: 'Front', exact: true }).click()
  expect(await difference(front, await settled())).toBeLessThan(0.005)
})

/** Settled pictures of the 3D scene, and how much two of them differ. */
function sceneShots({ page }: { page: Page }) {
  const scene = page.locator('canvas[data-engine]')
  const settled = async () => {
    await page.waitForTimeout(2_500)
    return (await scene.screenshot()).toString('base64')
  }
  /** Share of pixels that differ visibly between two pictures of the scene. */
  const difference = (one: string, two: string) =>
    page.evaluate(
      async (pictures) => {
        const decoded = await Promise.all(
          pictures.map(async (picture) => {
            const image = new Image()
            image.src = `data:image/png;base64,${picture}`
            await image.decode()
            const canvas = document.createElement('canvas')
            canvas.width = image.width
            canvas.height = image.height
            const context = canvas.getContext('2d')!
            context.drawImage(image, 0, 0)
            return context.getImageData(0, 0, canvas.width, canvas.height).data
          }),
        )
        let differing = 0

        for (let at = 0; at < decoded[0]!.length; at += 4) {
          differing += [0, 1, 2].some((channel) => Math.abs(decoded[0]![at + channel]! - decoded[1]![at + channel]!) > 16) ? 1 : 0
        }

        return differing / (decoded[0]!.length / 4)
      },
      [one, two],
    )
  return { scene, settled, difference }
}

/** A design with ink on the front, opened on the Preview step. */
async function inkedPreview({ page, label }: { page: Page; label: string }) {
  await openDesign({ page, label, tech: false })
  await chooseTool({ page, tool: 'Draw' })
  await page.getByRole('button', { name: 'Oxblood' }).first().click()
  await page.getByRole('slider', { name: 'Size' }).fill('0.06')
  await drawStroke({ page, panel: 'Front' })
  await saved({ read: async () => (await layers({ page, kind: 'paint' })).flatMap((layer) => layer.strokes ?? []).length }).toBe(1)
  await expectSaved({ page })

  const url = new URL(page.url())
  url.searchParams.set('step', 'preview')
  await page.goto(url.toString())
  return page.getByRole('radiogroup', { name: 'Camera' })
}

test('a hand turn from a held side stays turned, and picking the side again takes it back', async ({ page }) => {
  // Founder review 2, point 2: picking Back turns the tee, but a turn by hand
  // used to spring back to Back once the press let go.
  test.setTimeout(120_000)
  const camera = await inkedPreview({ page, label: 'held-turn' })
  const { scene, settled, difference } = sceneShots({ page })

  await camera.getByRole('radio', { name: 'Back', exact: true }).click()
  const back = await settled()

  const box = (await scene.boundingBox())!
  await drag({
    page,
    from: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    to: { x: box.x + box.width / 2 + 180, y: box.y + box.height / 2 },
  })
  // The hand turn lets go of Back, and the tee stays where it was turned.
  await expect(camera.getByRole('radio', { name: 'Orbit', exact: true })).toHaveAttribute('aria-checked', 'true')
  expect(await difference(back, await settled())).toBeGreaterThan(0.005)

  await camera.getByRole('radio', { name: 'Back', exact: true }).click()
  expect(await difference(back, await settled())).toBeLessThan(0.005)
})

test('a zoom on a held side stays zoomed, and a tap while the camera glides lets it arrive', async ({ page }) => {
  // Review of #406: the wheel didn't let go of a held side, so a zoom sprang
  // back; and the glide's own motion during a tap counted as a hand turn.
  test.setTimeout(120_000)
  const camera = await inkedPreview({ page, label: 'held-zoom' })
  const { scene, settled, difference } = sceneShots({ page })
  const box = (await scene.boundingBox())!
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }

  await camera.getByRole('radio', { name: 'Back', exact: true }).click()
  const back = await settled()

  await page.mouse.move(middle.x, middle.y)
  await page.mouse.wheel(0, -400)
  await expect(camera.getByRole('radio', { name: 'Orbit', exact: true })).toHaveAttribute('aria-checked', 'true')
  expect(await difference(back, await settled())).toBeGreaterThan(0.005)

  // From Front, pick Back and tap the tee straight away, mid-glide: the tap
  // doesn't let go, and the camera still arrives on Back.
  await camera.getByRole('radio', { name: 'Front', exact: true }).click()
  await settled()
  await camera.getByRole('radio', { name: 'Back', exact: true }).click()
  await page.mouse.click(middle.x, middle.y)
  await expect(camera.getByRole('radio', { name: 'Back', exact: true })).toHaveAttribute('aria-checked', 'true')
  expect(await difference(back, await settled())).toBeLessThan(0.005)
})

test('at phone width each panel keeps its shape and fits, and a sleeve can be drawn on', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await openDesign({ page, label: 'phone', tech: false })
  await showPanels({ page })

  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  const front = panelCanvas({ page, panel: 'Front' })
  await expect(front).toBeVisible()
  const frontBox = (await front.boundingBox())!
  expect(frontBox.width / frontBox.height).toBeCloseTo(newTeePanelAspect({ panel: 'front' }), 1)
  expect(frontBox.x + frontBox.width).toBeLessThanOrEqual(390)
  expect(await overflow()).toBeLessThanOrEqual(0)

  await page.getByRole('navigation', { name: 'Draw' }).getByRole('button', { name: 'Right sleeve' }).click()
  const sleeve = panelCanvas({ page, panel: 'Right sleeve' })
  await expect(sleeve).toBeVisible()
  const sleeveBox = (await sleeve.boundingBox())!
  expect(sleeveBox.width / sleeveBox.height).toBeCloseTo(newTeePanelAspect({ panel: 'right' }), 1)
  expect(sleeveBox.x + sleeveBox.width).toBeLessThanOrEqual(390)
  expect(await overflow()).toBeLessThanOrEqual(0)

  await sleeve.scrollIntoViewIfNeeded()
  const inView = (await sleeve.boundingBox())!
  await drag({
    page,
    from: { x: inView.x + inView.width * 0.3, y: inView.y + inView.height * 0.5 },
    to: { x: inView.x + inView.width * 0.7, y: inView.y + inView.height * 0.5 },
  })
  await saved({ read: async () => (await layers({ page, panel: 'Right sleeve', kind: 'paint' })).length }).toBe(1)
})
