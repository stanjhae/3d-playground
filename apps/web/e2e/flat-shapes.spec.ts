import { expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, drawStroke, newEmail, panelCanvas, showAllSides, sideButton, signIn, startDesign } from './helpers'
import { backInView, expectEverySideShaped, expectFirstZipJacketShaped, expectShaped, offGarment, redOnStage, turnOnPattern } from './flat-shapes'

/** The Flat view on the desktop; the phone's and tablet's are in `touch.spec.ts`. */
const EVIDENCE = process.env.FLAT_SHAPES_EVIDENCE
const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

for (const { garment, pattern } of [
  { garment: 'tee', pattern: false },
  { garment: 'tee', pattern: true },
  // The zip jacket, from the client's screenshot: the version new designs get (@2).
  { garment: 'coat', pattern: false },
  { garment: 'coat', pattern: true },
]) {
  const what = `${garment}${pattern ? ' in Pattern mode' : ''}`

  test(`${what}: every side and thumbnail is the garment's shape, one at a time and all at once`, async ({ page }) => {
    test.setTimeout(180_000)

    if (pattern) {
      const email = newEmail({ label: 'flat-shapes' })
      emails.push(email)
      await signIn({ page, email })
    }

    await startDesign({ page, garment })

    if (pattern) {
      await turnOnPattern({ page })
    }

    await chooseTool({ page, tool: 'Draw' })
    await expectEverySideShaped({ page, garment: what })

    if (EVIDENCE) {
      await page.screenshot({ path: `${EVIDENCE}/${garment}${pattern ? '-pattern' : ''}-1280.png` })
    }

    await showAllSides({ page })

    for (const panel of ['Front', 'Back', 'Right sleeve', 'Left sleeve'] as const) {
      await expectShaped(panelCanvas({ page, panel }), `${what}, all sides: ${panel}`)
    }

    if (EVIDENCE) {
      await page.screenshot({ path: `${EVIDENCE}/${garment}${pattern ? '-pattern' : ''}-all-1280.png` })
    }
  })
}

for (const pattern of [false, true]) {
  test(`a saved zip jacket on its first version keeps its shapes${pattern ? ' in Pattern mode' : ', and takes the new one\'s when moved'}`, { tag: '@dev-server' }, async ({ page }) => {
    test.setTimeout(240_000)
    const email = newEmail({ label: 'flat-shapes-v1' })
    emails.push(email)
    await signIn({ page, email })
    await expectFirstZipJacketShaped({ page, pattern })
  })
}

test('until a shape is known the side is a plain neutral with no edge, says so, and never becomes a rectangle', async ({ page }) => {
  test.setTimeout(120_000)
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  // Neither the model nor the outlines kept for it arrive until let go; then only the outlines do.
  await page.route(/\/panel-outlines\.json$/, async (route) => {
    await held
    await route.continue()
  })
  await page.route(/\/models\/bomber\.glb$/, async (route) => {
    await held
    await route.abort()
  })
  await page.goto('/create?step=design&garment=bomber&fresh=1')
  const front = panelCanvas({ page, panel: 'Front' })
  await expect(front).toHaveAttribute('data-garment-shape', 'pending', { timeout: 30_000 })
  await expect(page.getByTestId('side-shape-note').first()).toHaveText('Loading this side…')
  // Every pixel is the neutral: no cloth, and no line round it.
  await expect.poll(() => offGarment(front)).toBe(1)

  release()
  await expectShaped(front, 'the front, from its kept outline')
  await expect(page.getByTestId('side-shape-note')).toHaveCount(0)
})

test('ink shows only inside the drawn shape', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'flat-ink' })
  emails.push(email)
  await signIn({ page, email })
  await startDesign({ page, garment: 'tee' })
  await turnOnPattern({ page })
  await chooseTool({ page, tool: 'Draw' })
  const front = panelCanvas({ page, panel: 'Front' })
  await expectShaped(front, 'the front')
  const before = await offGarment(front)
  await drawStroke({ page, panel: 'Front' })
  // Along the armhole, from off the garment on to it.
  const box = (await front.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.02, box.y + box.height * 0.15)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.2, { steps: 10 })
  await page.mouse.up()
  const inkAt = (x: number) =>
    front.evaluate((node, at) => {
      const canvas = node as HTMLCanvasElement
      const [r] = canvas.getContext('2d')!.getImageData(Math.round(canvas.width * at.x), Math.round(canvas.height * at.y), 1, 1).data
      return r! < 90
    }, { x, y: 0.15 + ((x - 0.02) / 0.48) * 0.05 })
  await expect.poll(() => inkAt(0.4), { message: 'ink on the cloth' }).toBe(true)
  expect(await inkAt(0.08), 'none off it').toBe(false)
  expect(Math.abs((await offGarment(front)) - before), 'the shape is as it was').toBeLessThan(0.002)
})

test('the two views point at each other: a thumbnail lights its side in 3D, a tap in 3D brings it forward', async ({ page }) => {
  test.setTimeout(180_000)
  await startDesign({ page, garment: 'tee' })
  await chooseTool({ page, tool: 'Draw' })
  await expectShaped(panelCanvas({ page, panel: 'Front' }), 'the front')
  const spot = await backInView({ page })
  await expect(panelCanvas({ page, panel: 'Front' })).toHaveAttribute('aria-label', /active/)

  // The camera faces the back: the back's outline shows there while its thumbnail is pointed at, and goes after.
  await page.mouse.move(0, 0)
  await expect.poll(() => redOnStage({ page }), { timeout: 20_000 }).toBeLessThan(40)
  await sideButton({ page, panel: 'Back' }).hover()
  await expect.poll(() => redOnStage({ page }), { timeout: 20_000 }).toBeGreaterThan(100)

  if (EVIDENCE) {
    await page.screenshot({ path: `${EVIDENCE}/highlight-back-1280.png` })
  }

  await page.mouse.move(0, 0)
  await expect.poll(() => redOnStage({ page }), { timeout: 20_000 }).toBeLessThan(40)

  // A drag only turns the garment.
  await page.mouse.move(spot.x, spot.y)
  await page.mouse.down()
  await page.mouse.move(spot.x + 30, spot.y, { steps: 6 })
  await page.mouse.up()
  await expect(panelCanvas({ page, panel: 'Front' })).toHaveAttribute('aria-label', /active/)

  const again = await backInView({ page })
  await page.mouse.click(again.x, again.y)
  await expect(panelCanvas({ page, panel: 'Back' })).toHaveAttribute('aria-label', /active/)
})
