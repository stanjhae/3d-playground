import { type Page, expect, test } from '@playwright/test'

import { INK_COLORS } from '../src/lib/paint-colors'
import { chooseTool, confirmBlankPublish, deleteAccounts, drawStroke, expectNoCspViolations, expectSaved, focusSide, newEmail, openPanel, newTeePanelAspect, panelCanvas, showAllSides, signIn, graphicTile, watchCsp } from './helpers'

/**
 * What reaches the 3D garment and the published pictures, read from their
 * own pixels (R03, R05, R07, R14, R16, R17). `render-proof.test.ts` holds the
 * atlas checks these rest on.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type Layer = { kind: string; content?: string; x?: number; strokes?: unknown[] }
type Head = { seq: number; content: { base: { kind: string; color?: string }; panels: Record<string, { layers: Layer[] }>; avatar?: { id: string } } }
type Stats = { oxblood: number; meadow: number; blue: number; bright: number; skin: number; gold: number; tee: [number, number, number]; total: number }

const color = (name: string) => INK_COLORS.find((ink) => ink.name === name)!.value

async function openDesign({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
}

async function savedHead({ page }: { page: Page }): Promise<Head> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head
  }, designId)
}

async function goToStep({ page, step }: { page: Page; step: string }) {
  const url = new URL(page.url())
  url.searchParams.set('step', step)
  await page.goto(url.toString())
  await expectSaved({ page })
}

async function chooseInk({ page, name }: { page: Page; name: string }) {
  await chooseTool({ page, tool: 'Draw' })
  await page.getByRole('button', { name }).first().click()
  await page.getByRole('slider', { name: 'Size' }).fill('0.06')
}

async function sceneShot({ page }: { page: Page }) {
  await page.waitForTimeout(2_000)
  // The "still loading" note sits over the scene; on a slow runner it can
  // still be showing, and would be photographed with the cloth.
  await expect(page.getByRole('status').filter({ hasText: /still loading/ })).toHaveCount(0, { timeout: 20_000 })
  // The middle of the scene only: side rails sit over the canvas's edges, and
  // the camera views float over its bottom.
  const box = (await page.locator('canvas[data-engine]').boundingBox())!
  const clip = { x: box.x + box.width * 0.3, y: box.y, width: box.width * 0.4, height: box.height - 96 }
  return (await page.screenshot({ clip })).toString('base64')
}

/** Try-on is opt-in on the publish step: put the tee on the first figure. */
/** Puts the figure on. It's saved with the design, so it may already be on, and a second click would take it off. */
async function tryOn({ page }: { page: Page }) {
  const figure = page.getByRole('button', { name: 'Tall · Male', exact: true })

  if ((await figure.getAttribute('aria-pressed')) !== 'true') {
    await figure.click()
  }

  await expect(figure).toHaveAttribute('aria-pressed', 'true')
}

async function viewFrom({ page, side }: { page: Page; side: string }) {
  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: side, exact: true }).click()
  return sceneShot({ page })
}

/** Colour counts in a picture, and the median colour of the lit cloth. */
function statsOf({ page, picture, type = 'image/png' }: { page: Page; picture: string; type?: string }): Promise<Stats> {
  return page.evaluate(
    async ({ picture, type }) => {
      const image = new Image()
      image.src = `data:${type};base64,${picture}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
      const stats = { oxblood: 0, meadow: 0, blue: 0, bright: 0, skin: 0, gold: 0, total: data.length / 4 }
      const lit: number[][] = []

      for (let at = 0; at < data.length; at += 4) {
        const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!]
        stats.oxblood += r > g + 45 && r > b + 30 && r < 170 && g < 70 ? 1 : 0
        stats.meadow += g > r + 8 && g > b + 25 && g < 170 ? 1 : 0
        stats.blue += b > r + 30 && b > g + 15 ? 1 : 0
        stats.skin += r > g + 15 && g > b + 15 && r > 180 ? 1 : 0
        // The studio's selection gold (#c4a15a), lit or shaded.
        stats.gold += r >= g && r > 120 && g > 90 && r - b > 55 && g - b > 35 ? 1 : 0

        if (r > 190 && g > 190 && b > 180) {
          stats.bright += 1
          lit.push([r, g, b])
        }
      }

      lit.sort((one, two) => one[0]! + one[1]! + one[2]! - (two[0]! + two[1]! + two[2]!))
      return { ...stats, tee: (lit[Math.floor(lit.length / 2)] ?? [0, 0, 0]) as [number, number, number] }
    },
    { picture, type },
  )
}

/** Share of pixels that differ visibly between two same-sized pictures. */
function difference({ page, one, two, type = 'image/png' }: { page: Page; one: string; two: string; type?: string }) {
  return page.evaluate(
    async ({ pictures, type }) => {
      const decoded = await Promise.all(
        pictures.map(async (picture) => {
          const image = new Image()
          image.src = `data:${type};base64,${picture}`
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
        differing += [0, 1, 2].some((channel) => Math.abs(decoded[0]![at + channel]! - decoded[1]![at + channel]!) > 24) ? 1 : 0
      }

      return differing / (decoded[0]!.length / 4)
    },
    { pictures: [one, two], type },
  )
}

async function publish({ page }: { page: Page }) {
  await goToStep({ page, step: 'share' })
  const { seq } = await savedHead({ page })
  await page.getByRole('button', { name: /^(Publish publicly…|Publish latest)$/ }).click()
  await page.getByRole('button', { name: /^(Confirm publish|Publish v\d+)$/ }).click()
  await expect(page.getByTestId('publication-live')).toHaveAttribute('data-published-seq', String(seq), { timeout: 120_000 })
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  return (await link.getAttribute('href'))!.split('/s/')[1]!
}

/** The published front picture, fetched as a visitor gets it. */
async function publishedFront({ page, slug }: { page: Page; slug: string }) {
  const payload = (await (await page.request.get(`/api/flp/public/${slug}`)).json()) as { renders: Record<string, string> }
  const response = await page.request.get(payload.renders.view_front!)
  expect(response.status()).toBe(200)
  return { picture: (await response.body()).toString('base64'), type: response.headers()['content-type']! }
}

test('ink drawn on a panel appears on the 3D garment straight away, on the side it was drawn', async ({ page }) => {
  test.setTimeout(180_000)
  await openDesign({ page, label: 'ink3d' })
  const blank = await sceneShot({ page })
  // The side being drawn on is outlined on the garment in the accent red; in
  // its shade a few of those pixels read as oxblood. Ink is many more.
  const blankOxblood = (await statsOf({ page, picture: blank })).oxblood
  expect(blankOxblood).toBeLessThan(30)

  await chooseInk({ page, name: 'Oxblood' })
  await drawStroke({ page, panel: 'Front' })
  // Still on the Design step: no reload, no save needed.
  await expect.poll(async () => (await statsOf({ page, picture: await sceneShot({ page }) })).oxblood, { timeout: 20_000 }).toBeGreaterThan(blankOxblood + 30)

  await chooseInk({ page, name: 'Meadow' })
  await drawStroke({ page, panel: 'Back' })
  await expectSaved({ page })

  await goToStep({ page, step: 'preview' })
  const front = await statsOf({ page, picture: await viewFrom({ page, side: 'Front' }) })
  const back = await statsOf({ page, picture: await viewFrom({ page, side: 'Back' }) })
  expect(front.oxblood).toBeGreaterThan(30)
  expect(back.oxblood).toBeLessThan(front.oxblood / 5)
  expect(back.meadow).toBeGreaterThan(front.meadow + 30)
})

test('a blank tee shows plain cloth inside the neck and cuffs: no selection outline lining it', async ({ page }) => {
  // The real tee is one open layer of cloth. The 3D selection outline is an
  // inflated back-facing shell, so on it the shell showed through the neck
  // and the cuffs as a speckled gold lining on every new tee (founder beta).
  await openDesign({ page, label: 'blank-trims' })

  for (const side of ['3/4', 'Front', 'Back']) {
    const { gold, total } = await statsOf({ page, picture: await viewFrom({ page, side }) })
    expect(gold / total, side).toBeLessThan(0.0005)
  }
})

test('the base colour changes the cloth, not the figure, and keeps the artwork', async ({ page }) => {
  test.setTimeout(180_000)
  await openDesign({ page, label: 'base3d' })
  await chooseInk({ page, name: 'Meadow' })
  await drawStroke({ page, panel: 'Front' })
  await expectSaved({ page })

  await goToStep({ page, step: 'preview' })
  await tryOn({ page })
  const before = await statsOf({ page, picture: await viewFrom({ page, side: 'Front' }) })
  expect(before.bright).toBeGreaterThan(500)

  await goToStep({ page, step: 'color' })
  await page.getByRole('button', { name: 'Oxblood' }).first().click()
  await expect.poll(async () => (await savedHead({ page })).content.base.color, { timeout: 20_000 }).toBe(color('Oxblood'))

  await goToStep({ page, step: 'preview' })
  await tryOn({ page })
  const after = await statsOf({ page, picture: await viewFrom({ page, side: 'Front' }) })
  expect(after.oxblood).toBeGreaterThan(500)
  // The light stage is bright too, so count what the cloth lost, not what is left.
  expect(before.bright - after.bright, JSON.stringify({ before, after })).toBeGreaterThan(after.oxblood / 2)
  expect(after.skin).toBeGreaterThan(before.skin * 0.8)
  expect(after.skin).toBeLessThan(before.skin * 1.2)
  // The stroke is still on it.
  expect(after.meadow).toBeGreaterThan(30)
})

test('publishing with a figure tried on photographs the tee alone and on the figure, saves the figure, and the share page wears it', async ({ page, context }) => {
  test.setTimeout(180_000)
  const violations = await watchCsp({ context })
  await openDesign({ page, label: 'tryonpub' })
  // A second colourway (a new cloth colour), pictured on the figure too.
  await openPanel({ page, name: 'Materials' })
  await page.getByTestId('colourways').getByRole('button', { name: 'Add colourway' }).click()
  await expectSaved({ page })
  await goToStep({ page, step: 'share' })
  await tryOn({ page })
  // The figure can take more than one 2 s settle to appear on CI's software
  // WebGL right after the step loads, so wait until it shows.
  let worn = await statsOf({ page, picture: await sceneShot({ page }) })
  await expect
    .poll(
      async () => {
        worn = await statsOf({ page, picture: await sceneShot({ page }) })
        return worn.skin
      },
      { timeout: 30_000, intervals: [0] },
    )
    .toBeGreaterThan(200)

  // The figure is saved with the design, not just shown.
  await expectSaved({ page })
  const head = await savedHead({ page })
  expect(head.content.avatar).toEqual({ id: 'atelier-tall' })
  const { seq } = head
  await page.getByRole('button', { name: 'Publish publicly…' }).click()
  await confirmBlankPublish({ page })
  await page.getByRole('button', { name: 'Confirm publish' }).click()
  await expect(page.getByTestId('publication-live')).toHaveAttribute('data-published-seq', String(seq), { timeout: 120_000 })
  // The figure comes back once the views are taken, and the rail says it's saved.
  await expect(page.getByText('Preview only', { exact: true })).toHaveCount(0)
  await expect(page.getByText(/Your pick is saved and shown when you publish/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tall · Male', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  const slug = (await link.getAttribute('href'))!.split('/s/')[1]!
  const front = await publishedFront({ page, slug })
  const frontSkin = (await statsOf({ page, ...front })).skin
  expect(frontSkin).toBeLessThan(worn.skin / 10)

  // Published looks: the figure wearing it is photographed too, front and back, and leads the page.
  const payload = (await (await page.request.get(`/api/flp/public/${slug}`)).json()) as { renders: Record<string, string> }
  expect(Object.keys(payload.renders)).toEqual(expect.arrayContaining(['look_front', 'look_back']))
  const lookResponse = await page.request.get(payload.renders.look_front!)
  expect(lookResponse.status()).toBe(200)
  const look = { picture: (await lookResponse.body()).toString('base64'), type: lookResponse.headers()['content-type']! }
  expect((await statsOf({ page, ...look })).skin).toBeGreaterThan(Math.max(100, frontSkin * 5))
  const colourway = await page.request.get(payload.renders.colourway_2!)
  expect(colourway.status()).toBe(200)
  const other = (await colourway.body()).toString('base64')
  // The same figure in another cloth: a good part of the picture changes.
  expect(await difference({ page, one: look.picture, two: other, type: look.type })).toBeGreaterThan(0.03)

  // The share page's 3D view wears it on the figure it was saved with.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 })
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 })
  })
  const viewer = await context.newPage()
  await viewer.setViewportSize({ width: 1280, height: 800 })
  await viewer.goto(`/s/${slug}`)
  await expect(viewer.getByTestId('share-stage')).toHaveAttribute('data-stage', 'ready', { timeout: 60_000 })
  await expect(viewer.getByTestId('share-3d-canvas')).toHaveAttribute('data-figure', 'worn')
  await expect(viewer.getByTestId('share-looks').getByText('On the figure', { exact: true })).toBeVisible()
  await viewer.close()
  expectNoCspViolations({ violations })
})

test('a moved layer shows in the 2D panel and the 3D view, and looks the same after reloading', async ({ page }) => {
  test.setTimeout(180_000)
  await openDesign({ page, label: 'both' })
  await chooseTool({ page, tool: 'Graphics' })
  await graphicTile({ page, label: 'Simple Cross' }).click()
  await expectSaved({ page })

  const panelPicture = () => panelCanvas({ page, panel: 'Front' }).evaluate((node) => (node as HTMLCanvasElement).toDataURL())
  const panelBefore = await panelPicture()
  const sceneBefore = await sceneShot({ page })
  const x = page.getByRole('textbox', { name: 'Position X, percent of panel' })
  await x.fill('30')
  await x.press('Enter')
  await expect.poll(panelPicture).not.toBe(panelBefore)
  await expectSaved({ page })
  const sceneAfter = await sceneShot({ page })
  expect(await difference({ page, one: sceneBefore, two: sceneAfter })).toBeGreaterThan(0.0005)

  await goToStep({ page, step: 'preview' })
  const moved = await viewFrom({ page, side: 'Front' })
  await page.reload()
  await expectSaved({ page })
  expect(await difference({ page, one: moved, two: await viewFrom({ page, side: 'Front' }) })).toBeLessThan(0.002)
})

test('a checked design keeps its look through save, restore and publishing, and matches the editor', async ({ page }) => {
  test.setTimeout(300_000)
  await openDesign({ page, label: 'published' })

  await goToStep({ page, step: 'color' })
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect.poll(async () => (await savedHead({ page })).content.base.kind, { timeout: 20_000 }).toBe('check')
  const checkSeq = (await savedHead({ page })).seq

  await goToStep({ page, step: 'preview' })
  const editorView = await statsOf({ page, picture: await viewFrom({ page, side: 'Front' }) })

  const slug = await publish({ page })
  const first = await publishedFront({ page, slug })
  const firstStats = await statsOf({ page, ...first })

  // The published picture has the same cloth as the editor's front view.
  firstStats.tee.forEach((value, channel) => {
    expect(Math.abs(value - editorView.tee[channel]!), `channel ${channel}`).toBeLessThan(24)
  })

  // Change it, then bring the checked version back from History.
  await goToStep({ page, step: 'color' })
  await page.getByRole('button', { name: 'Solid', exact: true }).click()
  await expect.poll(async () => (await savedHead({ page })).content.base.kind, { timeout: 20_000 }).toBe('solid')
  await goToStep({ page, step: 'design' })
  const history = page.getByRole('complementary', { name: 'Version history' })
  await history.getByRole('button', { name: 'Show' }).click()
  await history
    .getByRole('listitem')
    .filter({ hasText: new RegExp(`\\bv${checkSeq}(?![0-9])`) })
    .getByRole('button', { name: 'Restore', exact: true })
    .click()
  await history.getByRole('dialog', { name: /^Restore version/ }).getByRole('button', { name: 'Restore', exact: true }).click()
  await expect.poll(async () => (await savedHead({ page })).content.base.kind, { timeout: 20_000 }).toBe('check')

  const again = await publish({ page })
  expect(again).toBe(slug)
  const second = await publishedFront({ page, slug })
  expect(await difference({ page, one: first.picture, two: second.picture, type: first.type })).toBeLessThan(0.01)
})

/** A real square PNG of one bright colour, from the browser. */
async function squarePng({ page }: { page: Page }) {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 200
    canvas.height = 200
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ff00ff'
    context.fillRect(0, 0, 200, 200)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), 'image/png'))
    return btoa(Array.from(new Uint8Array(await blob.arrayBuffer()), (byte) => String.fromCharCode(byte)).join(''))
  })
  return Buffer.from(base64, 'base64')
}

/** Width / height of the magenta area in a picture; the cloth's shading dims it. */
function magentaShape({ page, picture }: { page: Page; picture: string }) {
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
    let [left, right, top, bottom] = [canvas.width, -1, canvas.height, -1]

    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        const at = (y * canvas.width + x) * 4

        if (pixels[at]! > pixels[at + 1]! + 70 && pixels[at + 2]! > pixels[at + 1]! + 70) {
          left = Math.min(left, x)
          right = Math.max(right, x)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
        }
      }
    }

    return { width: right - left + 1, height: bottom - top + 1 }
  }, picture)
}

test('a square image looks square on the 2D panel and on the tee, and each panel has its real shape', async ({ page }) => {
  test.setTimeout(180_000)
  await openDesign({ page, label: 'square' })
  // Every side drawn at once, to compare their shapes.
  await showAllSides({ page })

  const shape = async (panel: 'Front' | 'Back' | 'Right sleeve' | 'Left sleeve') =>
    (await panelCanvas({ page, panel }).boundingBox())!
  const front = await shape('Front')
  const sleeve = await shape('Right sleeve')
  expect(front.width / front.height).toBeCloseTo(newTeePanelAspect({ panel: 'front' }), 1)
  expect(sleeve.width / sleeve.height).toBeCloseTo(newTeePanelAspect({ panel: 'right' }), 1)

  await chooseTool({ page, tool: 'Upload' })
  await page.locator('input[type="file"]').setInputFiles({ name: 'square.png', mimeType: 'image/png', buffer: await squarePng({ page }) })
  await expect.poll(async () => ((await savedHead({ page })).content.panels.front!.layers.filter((layer) => layer.kind === 'image')).length, { timeout: 30_000 }).toBe(1)
  await expectSaved({ page })

  const onPanel = await panelCanvas({ page, panel: 'Front' }).evaluate((node) => {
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

    return { width: right - left + 1, height: bottom - top + 1 }
  })
  expect(onPanel.width / onPanel.height).toBeGreaterThan(0.93)
  expect(onPanel.width / onPanel.height).toBeLessThan(1.07)

  await goToStep({ page, step: 'preview' })
  // On a slow runner the studio can still be mounting the scene after
  // `sceneShot`'s wait (the terms check comes first): shoot until the
  // image is on the tee.
  let onTee = { width: 0, height: 0 }
  await expect
    .poll(
      async () => {
        onTee = await magentaShape({ page, picture: await viewFrom({ page, side: 'Front' }) })
        return onTee.width
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)
  console.log(`[square] panel ${onPanel.width}x${onPanel.height}, tee ${onTee.width}x${onTee.height}`)
  // Measured from the front camera, with the cloth curving away at the sides.
  expect(onTee.width / onTee.height).toBeGreaterThan(0.85)
  expect(onTee.width / onTee.height).toBeLessThan(1.15)
})

test('a design saved on the older template keeps its look and its 6:7 panels', async ({ page }) => {
  test.setTimeout(120_000)
  await openDesign({ page, label: 'oldtemplate' })
  const head = await savedHead({ page })
  const created = await page.evaluate(async (content) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch('/api/flp/designs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mutationKey: crypto.randomUUID(),
        title: 'Old template',
        content: { ...content, template: { id: 'tee-crew-short', version: 2 } },
      }),
    })
    return (await response.json()).designId as string
  }, head.content)

  await page.goto(`/create?cloud=${created}&step=design`)
  await expectSaved({ page })
  await focusSide({ page, panel: 'Right sleeve' })
  const box = (await panelCanvas({ page, panel: 'Right sleeve' }).boundingBox())!
  expect(box.width / box.height).toBeCloseTo(6 / 7, 1)

  await drawStroke({ page, panel: 'Front' })
  await expectSaved({ page })
  const saved = await savedHead({ page })
  expect((saved.content as unknown as { template: { version: number } }).template.version).toBe(2)
})
