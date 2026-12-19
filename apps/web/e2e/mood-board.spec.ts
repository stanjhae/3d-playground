import { type Locator, type Page, expect, test } from '@playwright/test'

import { createTee } from './garment-step'
import { deleteAccounts, expectNoCspViolations, expectSaved, newEmail, openPanel, signIn, watchCsp } from './helpers'

/**
 * Mood boards (4 Dec): beside the garment, a designer collects images,
 * colours and notes for one design, arranges them, undoes, and places a
 * board image on the garment in one action (a button, or a drag onto the
 * cloth). The board's colours show in every colour picker. The board is
 * stored apart from the design: the design's document never holds it. At lg
 * it docks at the right and the stage stops short of it, so the garment stays
 * in view to drop on, down to laptop sizes. On a phone it is a full-height
 * sheet.
 *
 * Uploading needs local Supabase storage; see docs/e2e.md.
 */

// A pro tool, off in the consumer studio (collaborator, 5 Dec): these run
// only against a build with `VITE_FLP_MOOD_BOARD=true`, which the `all`
// flag profile (the default, playwright.config.ts) sets.
test.skip(
  process.env.VITE_FLP_MOOD_BOARD !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all',
  'The mood board is off: set VITE_FLP_MOOD_BOARD=true or E2E_FLAGS=all',
)

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const STAGE = 'canvas[aria-describedby="studio-scene-description"]'

type Board = { revision: number; content: { items: Array<{ id: string; kind: string; assetId?: string; color?: string; text?: string; x: number; y: number; w?: number }> } }
type Layer = { kind: string; assetId?: string }

async function authed<T>({ page, path }: { page: Page; path: string }): Promise<T> {
  return page.evaluate(async (url) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    return response.json()
  }, path)
}

const designIdOf = ({ page }: { page: Page }) => new URL(page.url()).searchParams.get('cloud')!

function savedBoard({ page }: { page: Page }) {
  return authed<Board>({ page, path: `/api/flp/designs/${designIdOf({ page })}/mood-board` })
}

async function headContent({ page }: { page: Page }) {
  await expectSaved({ page })
  return (await authed<{ head: { content: { panels: Record<string, { layers: Layer[] }> } } }>({ page, path: `/api/flp/designs/${designIdOf({ page })}` })).head.content
}

/** A PNG made in the page: two flat colours side by side. */
async function twoColourPng({ page }: { page: Page }) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 120
    canvas.height = 80
    const context = canvas.getContext('2d')!
    context.fillStyle = '#d01020'
    context.fillRect(0, 0, 80, 80)
    context.fillStyle = '#1030c0'
    context.fillRect(80, 0, 40, 80)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  return Buffer.from(base64, 'base64')
}

async function openDesign({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
}

function board({ page }: { page: Page }) {
  return page.getByTestId('mood-board')
}

function poll<T>(read: () => Promise<T>) {
  return expect.poll(read, { timeout: 20_000 })
}

/** A point on the front of the 3D cloth that the board doesn't cover. */
async function frontOfCloth({ page }: { page: Page }) {
  const found = await page.locator(STAGE).evaluate((node) => {
    type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
    const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt
    const rect = node.getBoundingClientRect()

    for (let row = 1; row < 24; row += 1) {
      for (let column = 1; column < 24; column += 1) {
        const x = rect.left + (rect.width * column) / 24
        const y = rect.top + (rect.height * row) / 24

        if (probe?.(x, y)?.panel === 'front' && document.elementFromPoint(x, y) === node) {
          return { x, y }
        }
      }
    }

    return null
  })
  expect(found, 'an uncovered point on the front of the cloth').not.toBeNull()
  return found!
}

/**
 * The open board leaves the garment clear (laptop fix, 4 Dec): the stage
 * stops short of the board, so the middle of the 3D canvas is uncovered
 * cloth, wide enough to aim a drop at.
 */
async function expectGarmentClear({ page, label }: { page: Page; label: string }) {
  const read = () =>
    page.locator(STAGE).evaluate((node) => {
      type Probe = (clientX: number, clientY: number) => { panel: string } | null
      const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt
      const rect = node.getBoundingClientRect()
      const boardRect = document.querySelector('[data-testid="mood-board"]')!.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      return {
        clearOfBoard: rect.right <= boardRect.left + 1,
        wideEnough: rect.width >= 300,
        centreUncovered: document.elementFromPoint(x, y) === node,
        centrePanel: probe?.(x, y)?.panel ?? null,
      }
    })
  await expect.poll(read, { message: label }).toEqual({ clearOfBoard: true, wideEnough: true, centreUncovered: true, centrePanel: 'front' })
}

async function dragTo({ page, handle, to }: { page: Page; handle: Locator; to: { x: number; y: number } }) {
  const from = (await handle.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 16 })
  await page.mouse.up()
}

test('a designer collects notes, colours and images, arranges them, undoes, and places an image on the garment', async ({ page, context }) => {
  test.setTimeout(180_000)
  const violations = await watchCsp({ context })
  await openDesign({ page, label: 'mood-board' })
  const before = JSON.stringify(await headContent({ page }))

  const toggle = page.getByRole('navigation', { name: 'Studio' }).getByRole('button', { name: 'Mood board' })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(board({ page }).getByRole('heading', { name: 'Mood board' })).toBeVisible()
  await expect(board({ page })).toContainText('Only you see the board')
  await expectGarmentClear({ page, label: '1280×800' })

  // A note, written in.
  await board({ page }).getByRole('button', { name: 'Add note' }).click()
  const text = board({ page }).getByRole('textbox', { name: 'Note text' })
  await text.fill('Washed linen, late summer')
  await text.blur()
  await poll(async () => (await savedBoard({ page })).content.items.map((item) => item.text)).toEqual(['Washed linen, late summer'])

  // Dragged across the board: one undo step, then back.
  const note = board({ page }).getByRole('button', { name: /^Note: Washed linen/ })
  const start = (await savedBoard({ page })).content.items[0]!
  const box = (await note.boundingBox())!
  await page.mouse.move(box.x + 10, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + 70, box.y + 90, { steps: 8 })
  await page.mouse.up()
  await poll(async () => (await savedBoard({ page })).content.items[0]!.y).toBeGreaterThan(start.y)
  await board({ page }).getByRole('button', { name: 'Undo on the board' }).click()
  await poll(async () => (await savedBoard({ page })).content.items[0]!.y).toBe(start.y)

  // A swatch from the picker.
  await board({ page }).getByText('Add a colour').click()
  await board({ page }).getByRole('button', { name: 'Board colour: hex code' }).click()
  const hex = board({ page }).getByRole('textbox', { name: 'Board colour: hex' })
  await hex.fill('#2b6e4f')
  await hex.press('Enter')
  await board({ page }).getByRole('button', { name: 'Add colour to board' }).click()
  await poll(async () => (await savedBoard({ page })).content.items.filter((item) => item.kind === 'swatch').map((item) => item.color)).toContain('#2b6e4f')

  // An image: uploaded as any upload is, its colours picked out under it.
  await page.getByTestId('mood-board-file').setInputFiles({ name: 'mood.png', mimeType: 'image/png', buffer: await twoColourPng({ page }) })
  await poll(async () => (await savedBoard({ page })).content.items.filter((item) => item.kind === 'image').length).toBe(1)
  // A red and a blue (give or take the thumbnail's resampling at their edge).
  const rgb = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))
  await poll(async () => {
    const colours = (await savedBoard({ page })).content.items.filter((item) => item.kind === 'swatch').map((item) => rgb(item.color!))
    return {
      red: colours.some(([r, g, b]) => r! > 150 && g! < 80 && b! < 80),
      blue: colours.some(([r, g, b]) => b! > 150 && r! < 80 && g! < 100),
    }
  }).toEqual({ red: true, blue: true })
  const image = (await savedBoard({ page })).content.items.find((item) => item.kind === 'image')!
  await expect(board({ page }).getByRole('button', { name: 'Image on the mood board' }).locator('img')).toBeVisible()

  // Resized from its corner.
  const corner = board({ page }).getByTestId('mood-board-resize')
  // The board's column scrolls: at a laptop's width the corner can sit below its fold.
  await corner.scrollIntoViewIfNeeded()
  const cornerBox = (await corner.boundingBox())!
  await page.mouse.move(cornerBox.x + cornerBox.width / 2, cornerBox.y + cornerBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(cornerBox.x - 40, cornerBox.y, { steps: 6 })
  await page.mouse.up()
  await poll(async () => (await savedBoard({ page })).content.items.find((item) => item.kind === 'image')!.w).toBeLessThan(image.w!)

  // Nothing on the board has touched the design.
  expect(JSON.stringify(await headContent({ page }))).toBe(before)

  // Every colour picker offers the board's colours.
  await openPanel({ page, name: 'Colour & fabric' })
  // In the one colour grid, as swatches of their own (client photos 7 and 8, 11 Dec). A colour shows
  // once: the green typed on the board is a recent colour now, the board's others are its own.
  const cloth = page.locator('[data-colour-choice]').filter({ has: page.getByRole('button', { name: 'Colour in use #f3efe6' }) })
  await expect(cloth.getByRole('button', { name: 'Recent colour #2b6e4f' })).toBeVisible()
  await expect(cloth.getByRole('button', { name: 'Mood board colour #d01020' })).toBeVisible()

  // Placed on the garment in one action.
  await board({ page }).getByRole('button', { name: 'Image on the mood board' }).click()
  await board({ page }).getByRole('button', { name: 'Place on garment' }).click()
  // A board image going onto the garment asks the rights question once, like any upload.
  await page.getByRole('button', { name: 'I own it or may use it' }).click()
  await poll(async () => (await headContent({ page })).panels.front!.layers.filter((layer) => layer.assetId === image.assetId).length).toBe(1)

  // Or dragged onto the cloth.
  await dragTo({ page, handle: board({ page }).getByTestId('mood-board-drag'), to: await frontOfCloth({ page }) })
  await poll(async () => (await headContent({ page })).panels.front!.layers.filter((layer) => layer.assetId === image.assetId).length).toBe(2)

  // The board survives a reload.
  await page.reload()
  await expectSaved({ page })
  await page.getByRole('navigation', { name: 'Studio' }).getByRole('button', { name: 'Mood board' }).click()
  await expect(board({ page }).getByRole('button', { name: /^Note: Washed linen/ })).toBeVisible()
  await board({ page }).getByRole('button', { name: 'Close mood board' }).click()
  await expect(board({ page })).toHaveCount(0)
  expectNoCspViolations({ violations })
})

test('at laptop sizes the open board leaves the garment in view', async ({ page }) => {
  test.setTimeout(120_000)
  await openDesign({ page, label: 'mood-board-laptop' })
  await page.getByRole('navigation', { name: 'Studio' }).getByRole('button', { name: 'Mood board' }).click()
  await expect(board({ page }).getByRole('heading', { name: 'Mood board' })).toBeVisible()

  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport)
    await expectGarmentClear({ page, label: `${viewport.width}×${viewport.height}` })
  }
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('the board opens as a full-height sheet and stays usable', async ({ page }) => {
    test.setTimeout(120_000)
    await openDesign({ page, label: 'mood-board-phone' })

    const rail = page.getByRole('navigation', { name: 'Studio' })
    await rail.getByRole('button', { name: 'More', exact: true }).tap()
    await rail.getByRole('button', { name: 'Mood board' }).tap()

    const sheet = board({ page })
    await expect(sheet).toBeVisible()
    const box = (await sheet.boundingBox())!
    expect(box.y).toBeLessThanOrEqual(1)
    expect(box.height).toBeGreaterThanOrEqual(843)
    expect(box.width).toBeGreaterThanOrEqual(389)

    await sheet.getByRole('button', { name: 'Add note' }).tap()
    await sheet.getByRole('textbox', { name: 'Note text' }).fill('Bias-cut hem')
    await sheet.getByRole('textbox', { name: 'Note text' }).blur()
    await poll(async () => (await savedBoard({ page })).content.items.map((item) => item.text)).toEqual(['Bias-cut hem'])

    // Nothing spills sideways on a phone.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

    await sheet.getByRole('button', { name: 'Close mood board' }).tap()
    await expect(sheet).toHaveCount(0)
  })
})
