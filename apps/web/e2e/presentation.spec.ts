import { type Browser, type Page, expect, test } from '@playwright/test'

import { chooseTool, confirmBlankPublish, deleteAccounts, expectSaved, newEmail, openPanel, signIn } from './helpers'

/**
 * How a published design is presented (collaborator point 8): the share
 * page's 3D stage, its Front / 3/4 / Back stills and Runway frame the whole
 * garment, large, with balanced margins, on a 1366×768 laptop. A tee and a
 * dress are published through the real studio (real stills, not
 * placeholders), and the garment's extent is read from the pixels.
 *
 * `PRESENTATION_SHOTS=<dir>` also saves the screenshots for the PR.
 */

const SHOTS = process.env.PRESENTATION_SHOTS
const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const LAPTOP = { width: 1366, height: 768 }
/**
 * Page chrome fixed over the stage: the Feedback tab sits on the right edge
 * of the screen, over a phone's stage. It isn't the garment, so it's hidden
 * while the garment's extent is read from the pixels.
 */
async function withoutOverlays<T>({ page, take }: { page: Page; take: () => Promise<T> }) {
  const toggle = (hidden: boolean) =>
    page.evaluate((hide) => {
      document.querySelectorAll<HTMLElement>('[data-feedback-button]').forEach((element) => {
        element.style.visibility = hide ? 'hidden' : ''
      })
    }, hidden)
  await toggle(true)

  try {
    return await take()
  } finally {
    await toggle(false)
  }
}

const OTHER_SCREENS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 375, height: 812 },
]

/** CI runners report few cores; pin a capable device so the page loads 3D by itself. */
const CAPABLE_DEVICE = () => {
  Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 })
  Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 })
}

/** The rows and columns of a picture that differ from its backdrop: the garment's extent, as shares of the picture. */
function extentOf({ page, png }: { page: Page; png: Buffer }) {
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
    // The backdrop is a soft vertical gradient: compare each pixel with its
    // row's edge pixels, so the gradient itself never counts as garment.
    // The stage has rounded corners (8 Dec): the page shows through them, so
    // the edge is read just inside the corner radius and the corners skipped.
    const inset = 16
    const corner = (x: number, y: number) => (x < inset || x >= canvas.width - inset) && (y < inset || y >= canvas.height - inset)
    let top = canvas.height
    let bottom = -1
    let left = canvas.width
    let right = -1

    for (let y = 0; y < canvas.height; y += 1) {
      const edge = at(inset, y)

      for (let x = 0; x < canvas.width; x += 1) {
        if (corner(x, y)) {
          continue
        }

        const index = at(x, y)
        const differs =
          Math.abs(pixels[index]! - pixels[edge]!) + Math.abs(pixels[index + 1]! - pixels[edge + 1]!) + Math.abs(pixels[index + 2]! - pixels[edge + 2]!) > 60

        if (differs) {
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
          left = Math.min(left, x)
          right = Math.max(right, x)
        }
      }
    }

    return { top: top / canvas.height, bottom: (bottom + 1) / canvas.height, left: left / canvas.width, right: (right + 1) / canvas.width }
  }, png.toString('base64'))
}

async function shot({ page, name, target, hide }: { page: Page; name: string; target?: { screenshot: Page['screenshot'] }; hide?: boolean }) {
  const take = () => (target ?? page).screenshot(SHOTS ? { path: `${SHOTS}/${name}.png` } : {})
  const png = hide ? await withoutOverlays({ page, take }) : await take()
  return png
}

async function publishDesign({ page, label, button, word }: { page: Page; label: RegExp; button: string; word: string }) {
  await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Create' }).click()
  await page.getByRole('radiogroup', { name: 'Garment' }).getByRole('radio', { name: label }).click({ timeout: 20_000 })
  await page.getByRole('button', { name: button }).click({ timeout: 20_000 })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  const title = page.getByRole('textbox', { name: 'Design name' })
  await title.fill(`${word} presentation`)
  await title.press('Enter')
  await expectSaved({ page })
  // A colour and a word low on the front: the part a crop would cut first.
  await openPanel({ page, name: 'Materials' })
  await page.getByRole('button', { name: 'Oxblood' }).first().click()
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill(word)
  await page.getByPlaceholder('Your text').press('Enter')
  await expectSaved({ page })
  await page.keyboard.press('Escape')
  // The word's own atlas paints on the cloth a moment after it is placed.
  await page.waitForTimeout(3_000)

  await openPanel({ page, name: 'Publish' })
  await page.getByRole('button', { name: 'Publish publicly…' }).click()
  const blank = page.getByRole('checkbox', { name: 'Publish it with nothing on it' })

  if (await blank.isVisible().catch(() => false)) {
    await confirmBlankPublish({ page })
  }

  await page.getByRole('button', { name: 'Confirm publish' }).click()
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  await expect(link).toBeVisible({ timeout: 180_000 })
  return (await link.getAttribute('href'))!.split('/s/')[1]!
}

async function sharePage({ browser, slug, name }: { browser: Browser; slug: string; name: string }) {
  const context = await browser.newContext({ viewport: LAPTOP })
  await context.addInitScript(CAPABLE_DEVICE)
  const page = await context.newPage()
  await page.goto(`/s/${slug}`)
  const stage = page.getByTestId('share-stage')
  await expect(stage).toHaveAttribute('data-stage', 'ready', { timeout: 60_000 })
  await page.waitForTimeout(800)
  await shot({ page, name: `${name}-share` })

  // The 3D stage: the garment is the hero, whole and large.
  const stagePng = await withoutOverlays({ page, take: () => page.getByTestId('share-3d-canvas').screenshot() })
  const stageExtent = await extentOf({ page, png: stagePng })

  // The title and the main actions are above the fold with it.
  for (const locator of [stage, page.getByRole('heading', { level: 1 }), page.getByRole('link', { name: 'Make your own' })]) {
    const box = (await locator.boundingBox())!
    expect(box.y + box.height, 'above the fold').toBeLessThanOrEqual(LAPTOP.height)
  }

  // The published stills: each shows the whole garment.
  const stills = page.getByRole('img', { name: /(front|three-quarter|back) view$/ })
  await stills.first().scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  const row = page.locator('ul').filter({ has: stills.first() })
  await shot({ page, name: `${name}-stills`, target: row })
  const stillExtents = []

  for (let index = 0; index < 3; index += 1) {
    stillExtents.push(await extentOf({ page, png: await withoutOverlays({ page, take: () => stills.nth(index).screenshot() }) }))
  }

  // Runway: a few seconds in, still whole and in shot.
  await stage.scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: 'Runway' }).click()
  await page.waitForTimeout(2_500)
  const runwayPng = await shot({ page, name: `${name}-runway`, target: page.getByTestId('share-3d-canvas'), hide: true })
  const runwayExtent = await extentOf({ page, png: runwayPng })
  await page.getByRole('button', { name: 'Front' }).click()

  // Other common screens: the stage reframes as it changes shape, and on a
  // laptop or desktop it stays above the fold.
  const screens = []

  for (const viewport of OTHER_SCREENS) {
    await page.setViewportSize(viewport)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(1_000)
    await shot({ page, name: `${name}-share-${viewport.width}x${viewport.height}` })
    const box = (await stage.boundingBox())!
    screens.push({
      viewport,
      stageBottom: box.y + box.height,
      extent: await extentOf({ page, png: await shot({ page, name: `${name}-stage-${viewport.width}x${viewport.height}`, target: page.getByTestId('share-3d-canvas'), hide: true }) }),
    })
  }

  await context.close()
  return { stageExtent, stillExtents, runwayExtent, screens }
}

/** Whole: a margin on every side. Large: it fills most of the height. */
function expectFramed({ extent, what, minHeight }: { extent: { top: number; bottom: number; left: number; right: number }; what: string; minHeight: number }) {
  expect.soft(extent.top, `${what}: room above`).toBeGreaterThan(0.02)
  expect.soft(extent.bottom, `${what}: room below`).toBeLessThan(0.98)
  expect.soft(extent.left, `${what}: room at the left`).toBeGreaterThan(0.02)
  expect.soft(extent.right, `${what}: room at the right`).toBeLessThan(0.98)
  expect.soft(extent.bottom - extent.top, `${what}: fills the height`).toBeGreaterThan(minHeight)
}

for (const garment of [
  { name: 'tee', label: /^Tee/, button: 'Create a T-shirt', word: 'OLD' },
  { name: 'dress', label: /^Dress/, button: 'Create a dress', word: 'AISO' },
]) {
  test(`a published ${garment.name} is framed whole and large on its share page, stills and Runway`, async ({ page, browser }) => {
    test.setTimeout(300_000)
    const email = newEmail({ label: `present-${garment.name}` })
    emails.push(email)
    await page.setViewportSize(LAPTOP)
    await signIn({ page, email })
    const slug = await publishDesign({ page, ...garment })
    const { stageExtent, stillExtents, runwayExtent, screens } = await sharePage({ browser, slug, name: garment.name })

    expectFramed({ extent: stageExtent, what: 'stage', minHeight: 0.6 })
    stillExtents.forEach((extent, index) => expectFramed({ extent, what: `still ${index + 1}`, minHeight: 0.55 }))
    expectFramed({ extent: runwayExtent, what: 'runway', minHeight: 0.6 })

    for (const { viewport, stageBottom, extent } of screens) {
      const what = `stage at ${viewport.width}×${viewport.height}`
      expectFramed({ extent, what, minHeight: 0.6 })

      if (viewport.width >= 1024) {
        expect.soft(stageBottom, `${what}: above the fold`).toBeLessThanOrEqual(viewport.height)
      }
    }

    if (SHOTS) {
      // The My Studio card, as a laptop shows it.
      await page.goto('/studio')
      await page.waitForTimeout(2_000)
      await shot({ page, name: `${garment.name}-studio` })
    }
  })
}
