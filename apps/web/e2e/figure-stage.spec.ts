import { type Page, expect, test } from '@playwright/test'

import { confirmBlankPublish, deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * A design worn on the figure, on its share page at 1366×768 (beta audit,
 * 6 Dec): the figure wears its base layer under the tee (not bare legs to
 * the hip), the 3D stage and its view buttons are above the fold, and
 * Runway keeps the whole stage in view below the site header, the figure
 * whole, head to feet, as it turns.
 *
 * `FIGURE_SHOTS=<dir>` also saves the screenshots for the PR.
 */

const SHOTS = process.env.FIGURE_SHOTS
const LAPTOP = { width: 1366, height: 768 }
const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** The rows and columns of a picture that differ from its backdrop, and its base-layer (graphite) pixels. */
function readPicture({ page, png }: { page: Page; png: Buffer }) {
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height)
    const at = (x: number, y: number) => (y * canvas.width + x) * 4
    let top = canvas.height
    let bottom = -1
    let graphite = 0
    // The stage's rounded, bordered rim isn't the backdrop; read inside it.
    const RIM = 4

    for (let y = RIM; y < canvas.height - RIM; y += 1) {
      const edge = at(RIM, y)

      for (let x = RIM; x < canvas.width - RIM; x += 1) {
        const p = at(x, y)
        const [r, g, b] = [pixels[p]!, pixels[p + 1]!, pixels[p + 2]!]

        if (Math.abs(r - pixels[edge]!) + Math.abs(g - pixels[edge + 1]!) + Math.abs(b - pixels[edge + 2]!) > 24) {
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
        }

        // A neutral mid grey: the base layer, lit or shaded (the skin is warm and pale, the tee white).
        graphite += r > 50 && r < 150 && Math.abs(r - g) < 14 && Math.abs(g - b) < 14 ? 1 : 0
      }
    }

    return { top: top / canvas.height, bottom: (bottom + 1) / canvas.height, graphite: graphite / (canvas.width * canvas.height) }
  }, png.toString('base64'))
}

async function shot({ page, name, target }: { page: Page; name: string; target?: { screenshot: Page['screenshot'] } }) {
  // The Feedback tab sits over the page's right edge; it isn't the design.
  await page.evaluate(() => document.querySelectorAll<HTMLElement>('[data-feedback-button]').forEach((element) => (element.style.visibility = 'hidden')))
  return (target ?? page).screenshot(SHOTS ? { path: `${SHOTS}/${name}.png` } : {})
}

test('a tee worn on the figure: base layer, stage above the fold, Runway whole', async ({ page, browser }) => {
  test.setTimeout(300_000)
  const email = newEmail({ label: 'figure-stage' })
  emails.push(email)
  await page.setViewportSize(LAPTOP)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'share')
  await page.goto(url.toString())
  await expectSaved({ page })
  const figure = page.getByRole('button', { name: 'Tall · Male', exact: true })

  if ((await figure.getAttribute('aria-pressed')) !== 'true') {
    await figure.click()
  }

  await expect(figure).toHaveAttribute('aria-pressed', 'true')
  await expectSaved({ page })
  await page.getByRole('button', { name: 'Publish publicly…' }).click()
  await confirmBlankPublish({ page })
  await page.getByRole('button', { name: 'Confirm publish' }).click()
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  await expect(link).toBeVisible({ timeout: 180_000 })
  const slug = (await link.getAttribute('href'))!.split('/s/')[1]!

  const context = await browser.newContext({ viewport: LAPTOP })
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 })
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 })
  })
  const viewer = await context.newPage()
  await viewer.goto(`/s/${slug}`)
  const stage = viewer.getByTestId('share-stage')
  await expect(stage).toHaveAttribute('data-stage', 'ready', { timeout: 60_000 })
  await expect(viewer.getByTestId('share-3d-canvas')).toHaveAttribute('data-figure', 'worn')
  // The figure's skin is left out where the cloth covers it once the cloth settles.
  await viewer.waitForTimeout(2_000)
  await shot({ page: viewer, name: 'figure-share' })
  const canvas = viewer.getByTestId('share-3d-canvas')
  const front = await readPicture({ page: viewer, png: await shot({ page: viewer, name: 'figure-stage-front', target: canvas }) })

  // Under the tee, shorts: not bare skin to the hip.
  expect.soft(front.graphite, 'the base layer shows below the tee').toBeGreaterThan(0.004)

  // The stage and its view buttons are above the fold.
  for (const locator of [stage, viewer.getByRole('button', { name: 'Front', exact: true }), viewer.getByRole('button', { name: 'Runway' })]) {
    const box = (await locator.boundingBox())!
    expect.soft(box.y + box.height, 'above the fold').toBeLessThanOrEqual(LAPTOP.height)
  }

  // Runway, pressed from wherever the page was scrolled: the whole stage
  // comes into view below the site header, and the figure stays whole.
  await viewer.evaluate(() => window.scrollTo(0, 300))
  await viewer.getByRole('button', { name: 'Runway' }).click()
  await viewer.waitForTimeout(1_200)
  const header = (await viewer.locator('header').first().boundingBox())!
  const stageBox = (await stage.boundingBox())!
  expect.soft(stageBox.y, 'the stage starts below the header').toBeGreaterThanOrEqual(header.y + header.height - 1)
  expect.soft(stageBox.y + stageBox.height, 'the stage ends on screen').toBeLessThanOrEqual(LAPTOP.height)

  for (const moment of [0, 1, 2]) {
    await viewer.waitForTimeout(1_500)
    await shot({ page: viewer, name: `figure-runway-page-${moment}` })
    const turning = await readPicture({ page: viewer, png: await shot({ page: viewer, name: `figure-runway-${moment}`, target: canvas }) })
    expect.soft(turning.top, `runway ${moment}: room above the head`).toBeGreaterThan(0.02)
    expect.soft(turning.bottom, `runway ${moment}: room below the feet`).toBeLessThan(0.98)
    expect.soft(turning.bottom - turning.top, `runway ${moment}: head to feet, large`).toBeGreaterThan(0.6)
  }

  await context.close()
})
