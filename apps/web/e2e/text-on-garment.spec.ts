import { expect, type Page, test } from '@playwright/test'

import { chooseTool, clothPoint, createTee, deleteAccounts, expectSaved, graphicTile, newEmail, panelCanvas, signIn, stageStill } from './helpers'

/**
 * Words on the garment (client review, 19 Dec): what is typed shows on the
 * chest at once, picked; a drag or a tap moves that word and never adds
 * another; it repeats over a side or every side. The phone's half is in
 * touch.spec.ts.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type SavedLayer = { id: string; kind: string; content?: string; x: number; y: number }

async function savedSides({ page }: { page: Page }): Promise<Record<string, SavedLayer[]>> {
  await expectSaved({ page })
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const { panels } = (await response.json()).head.content as { panels: Record<string, { layers: SavedLayer[] }> }
    return Object.fromEntries(Object.entries(panels).map(([panel, { layers }]) => [panel, layers]))
  }, new URL(page.url()).searchParams.get('cloud')!)
}

const names = async ({ page }: { page: Page }) => (await savedSides({ page })).front!.map((layer) => layer.content ?? layer.kind)
const field = (page: Page) => page.getByPlaceholder('Your text')

async function open({ page, label }: { page: Page; label: string }) {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1366, height: 900 })
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
}

test('a typed word is on the chest, picked, over a front full of graphics; a click moves it and adds no second', async ({ page }) => {
  await open({ page, label: 'word-chest' })
  await chooseTool({ page, tool: 'Graphics' })
  await graphicTile({ page, label: 'Anchor' }).click()
  const size = page.getByRole('textbox', { name: 'Size, percent' })
  await size.fill('80')
  await size.press('Enter')

  await chooseTool({ page, tool: 'Text' })
  const tools = page.locator('[data-studio-part="tools"]')
  await expect(tools.locator('[data-place-text]')).toHaveText('Type, then drag or tap to place.')
  await expect(page.getByRole('button', { name: /^(Add text|Tap to place)$/ })).toHaveCount(0)

  // By keyboard alone: typed, on, and picked, with the frame's handles round it.
  await field(page).pressSequentially('HELLO')
  await expect(page.getByRole('button', { name: 'Rotate handle', exact: true }).first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => names({ page }), { timeout: 30_000 }).toEqual(['image', 'HELLO'])
  const [graphic, chest] = (await savedSides({ page })).front as [SavedLayer, SavedLayer]
  expect(chest.y).toBeGreaterThan(0.6)
  // One set of controls.
  for (const name of ['Style', 'Size', 'Colour']) {
    await expect(tools.locator('[data-option-group] > div > button > span:first-child').filter({ hasText: new RegExp(`^${name}$`) })).toHaveCount(1)
  }

  // A click on the garment, on the graphic and clear of the action bar, moves the word there.
  await stageStill({ page })
  const spot = await clothPoint({ page, panel: 'front', x: 0.6, y: 0.25 })
  expect(spot, 'the front is in view').not.toBeNull()
  await page.mouse.click(spot!.x, spot!.y)
  await expect.poll(async () => (await savedSides({ page })).front![1]!.y, { timeout: 30_000 }).toBeLessThan(0.5)
  expect(await names({ page })).toEqual(['image', 'HELLO'])
  const [still] = (await savedSides({ page })).front!
  expect({ x: still!.x, y: still!.y }).toEqual({ x: graphic.x, y: graphic.y })

  // The box still edits that word; a second one is asked for, and the keyboard reaches it.
  await field(page).fill('HELLO YOU')
  await expect.poll(() => names({ page }), { timeout: 30_000 }).toEqual(['image', 'HELLO YOU'])
  await field(page).press('Tab')
  await expect(page.getByRole('button', { name: 'Another word', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(field(page)).toBeFocused()
  await expect(field(page)).toHaveValue('')
  await page.keyboard.type('TWO')
  await expect.poll(() => names({ page }), { timeout: 30_000 }).toEqual(['image', 'HELLO YOU', 'TWO'])
})

test('a word repeats over its side, then every side; each is one undo step, and a reload keeps the set', async ({ page }) => {
  await open({ page, label: 'word-repeat' })
  await chooseTool({ page, tool: 'Text' })
  await field(page).fill('EST')
  await field(page).press('Enter')
  await expect.poll(() => names({ page }), { timeout: 30_000 }).toEqual(['EST'])
  const undo = page.getByRole('button', { name: 'Undo' }).first()
  const count = async () => Object.entries(await savedSides({ page })).map(([, layers]) => layers.length)

  // Spacing and angle by keyboard.
  await page.getByRole('slider', { name: 'Repeat spacing' }).fill('2')
  await page.getByRole('slider', { name: 'Repeat angle' }).fill('-30')
  await page.getByRole('button', { name: 'Repeat over this side' }).click()
  await expect(page.locator('[data-text-repeated]')).toContainText('Repeated over the front')
  await expect.poll(async () => (await names({ page })).length, { timeout: 30_000 }).toBeGreaterThan(5)
  expect((await count()).filter((layers) => layers > 0)).toHaveLength(1)
  await undo.click()
  await expect.poll(() => names({ page }), { timeout: 30_000 }).toEqual(['EST'])

  await page.getByRole('button', { name: 'Repeat over all sides' }).click()
  await expect.poll(async () => (await count()).filter((layers) => layers > 0).length, { timeout: 30_000 }).toBe(4)
  const set = await savedSides({ page })
  await page.reload()
  await expectSaved({ page })
  await expect(page.getByRole('button', { name: /^EST ?, grouped$/ }).first()).toBeVisible({ timeout: 30_000 })
  expect(await savedSides({ page })).toEqual(set)
})

test('HELLO at the starting spacing reaches both edges of the front, evenly', async ({ page }, testInfo) => {
  await open({ page, label: 'word-edges' })
  await chooseTool({ page, tool: 'Text' })
  await field(page).fill('HELLO')
  await expect.poll(() => names({ page }), { timeout: 30_000 }).toEqual(['HELLO'])
  await expect(page.getByText('about 1×')).toBeVisible()
  await page.getByRole('button', { name: 'Repeat over this side' }).click()
  await expect(page.locator('[data-text-repeated]')).toContainText('Repeated over the front')

  // Centred on the side: as far in on the left as on the right, and on the hem as at the neck.
  await expect.poll(async () => (await names({ page })).length, { timeout: 30_000 }).toBeGreaterThan(5)
  const layers = Object.values(await savedSides({ page })).find((side) => side.length > 1)!
  for (const axis of ['x', 'y'] as const) {
    const at = layers.map((layer) => layer[axis])
    expect(Math.min(...at) + Math.max(...at)).toBeCloseTo(1)
  }

  // Letters drawn in the strip along each edge: the right one was bare (20 Dec). The shirt's outline starts about 5% in.
  const canvas = panelCanvas({ page, panel: 'Front' })
  const ink = () =>
    canvas.evaluate((node) => {
      const { width, height } = node as HTMLCanvasElement
      const { data } = (node as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, width, height)
      const found = { left: 0, right: 0 }
      for (let at = 0; at < data.length; at += 4) {
        if (data[at]! + data[at + 1]! + data[at + 2]! < 200) {
          const across = ((at / 4) % width) / width
          found.left += across < 0.15 ? 1 : 0
          found.right += across > 0.85 ? 1 : 0
        }
      }
      return Math.min(found.left, found.right)
    })
  await expect.poll(ink, { timeout: 15_000 }).toBeGreaterThan(50)
  await testInfo.attach('hello-repeated', { body: await page.screenshot(), contentType: 'image/png' })

  if (process.env.REPEAT_EVIDENCE_DIR) {
    await page.screenshot({ path: `${process.env.REPEAT_EVIDENCE_DIR}/hello-repeated-desktop.png` })
  }

  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(() => names({ page }), { timeout: 30_000 }).toEqual(['HELLO'])
})

test('a set too close to fit its side says how many words went on', async ({ page }) => {
  await open({ page, label: 'word-limit' })
  await chooseTool({ page, tool: 'Text' })
  await field(page).fill('HI')
  await page.getByRole('group', { name: 'Text size' }).getByRole('button', { name: 'Extra small' }).click()
  await page.getByRole('slider', { name: 'Repeat spacing' }).fill('0.25')
  await page.getByRole('button', { name: 'Repeat over this side' }).click()
  await expect(page.locator('[data-text-repeated]')).toContainText(/^40 of \d+ words fit: a side holds 40 layers/)
  await expect.poll(async () => (await names({ page })).length, { timeout: 30_000 }).toBe(40)
})

test('Graphics fills a side with a graphic only: no stripes or check there', async ({ page }) => {
  await open({ page, label: 'no-stripes' })
  await chooseTool({ page, tool: 'Graphics' })
  const fill = page.getByTestId('section-fill')
  await expect(fill).toContainText('Pick a graphic to repeat it over a side.')
  await expect(fill.getByRole('button', { name: /Stripes|Check/ })).toHaveCount(0)
  await graphicTile({ page, label: 'Anchor' }).click()
  await expect(fill.getByRole('button', { name: 'Fill this side' })).toBeVisible()
  await expect(fill.getByRole('button', { name: 'All sides' })).toBeVisible()
})
