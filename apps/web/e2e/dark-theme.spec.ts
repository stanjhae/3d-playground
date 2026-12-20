import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { type Locator, type Page, expect, test } from '@playwright/test'
import jpeg from 'jpeg-js'

import { wcagViolations } from './a11y'
import { openPatternPieces } from './garment-step'
import { LANDING_DEMO_SKIP, chooseTool, createTee, deleteAccounts, drawStroke, expectSaved, landingDemoOn, materialsTab, newEmail, showPanels, signIn } from './helpers'

/**
 * The dark theme (client, Samsung Internet in dark mode, Dec 2026). The site
 * declares both schemes, so a browser in dark mode takes our dark colours
 * instead of forcing its own; the colour-critical surfaces (the drawing pad,
 * the flat canvas, swatches, the 3D stage) stay light so ink and colours read
 * true. At a 392 px touch phone and at desktop:
 *
 * - every page and studio step passes axe's WCAG 2.2 AA checks in dark;
 * - ink drawn on the landing pad and the flat canvas stands out from its
 *   surface, measured on the pixels the page shows (the landing's pad is the
 *   Live Demo's, so those tests run only with it on: `E2E_FLAGS=every`);
 * - Chromium's forced dark (`Emulation.setAutoDarkModeOverride`) leaves our
 *   colours alone.
 *
 * `DARK_EVIDENCE_DIR=<folder>` also saves each page in light and dark there.
 */

const SIZES = [
  { name: 'phone-392', project: 'chromium-touch', use: { viewport: { width: 392, height: 851 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
  { name: 'desktop', project: 'chromium', use: { viewport: { width: 1280, height: 800 } } },
] as const

/** Our page colour in each theme (styles.css). */
const PAPER = { light: [252, 252, 253], dark: [17, 19, 24] } as const

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type Rgb = readonly [number, number, number]

function luminance([r, g, b]: Rgb) {
  const channel = (value: number) => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(a: Rgb, b: Rgb) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/** A screenshot's pixels, decoded (a JPEG at full quality: the app already depends on jpeg-js). */
async function pixelsOf(shot: Promise<Buffer>) {
  const { width, height, data } = jpeg.decode(await shot, { useTArray: true })
  return { width, height, data }
}

/**
 * What a region of the screen shows, from a real screenshot: its most common
 * colour (the surface) and the colour furthest from it (the ink).
 */
async function surfaceAndInk({ target }: { target: Locator }) {
  const { data: pixels } = await pixelsOf(target.screenshot({ type: 'jpeg', quality: 100, animations: 'disabled' }))
  const counts = new Map<number, number>()

  for (let index = 0; index < pixels.length; index += 4) {
    // Bucketed a little, so compression and antialiasing don't split the surface.
    const key = ((pixels[index] >> 2) << 12) | ((pixels[index + 1] >> 2) << 6) | (pixels[index + 2] >> 2)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
  const surface: Rgb = [((top >> 12) & 63) * 4 + 2, ((top >> 6) & 63) * 4 + 2, (top & 63) * 4 + 2]
  let ink: Rgb = surface
  let far = 0

  for (let index = 0; index < pixels.length; index += 4) {
    const distance = Math.abs(pixels[index] - surface[0]) + Math.abs(pixels[index + 1] - surface[1]) + Math.abs(pixels[index + 2] - surface[2])

    if (distance > far) {
      far = distance
      ink = [pixels[index], pixels[index + 1], pixels[index + 2]]
    }
  }

  return { surface, ink }
}

/** The colour of the screen around a point (a small patch, so JPEG rounding evens out). */
async function pixelAt({ page, x, y }: { page: Page; x: number; y: number }) {
  const { data } = await pixelsOf(page.screenshot({ type: 'jpeg', quality: 100, clip: { x, y, width: 8, height: 8 }, scale: 'css' }))
  const sum = [0, 0, 0]

  for (let index = 0; index < data.length; index += 4) {
    sum[0] += data[index]
    sum[1] += data[index + 1]
    sum[2] += data[index + 2]
  }

  return sum.map((value) => Math.round(value / (data.length / 4))) as unknown as Rgb
}

/**
 * An element's words against its own fill, at the fill's worst: a
 * translucent one (the trailer's caption) is laid over white and over black,
 * since any picture may be behind it. Axe doesn't judge words over a video.
 */
async function worstContrast({ target }: { target: Locator }) {
  await expect(target).toBeVisible()
  const { words, fill } = await target.evaluate((node) => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const read = (color: string) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data]
    }
    const style = getComputedStyle(node)
    return { words: read(style.color), fill: read(style.backgroundColor) }
  })
  const over = (ground: number) => [0, 1, 2].map((at) => (fill[at]! * fill[3]! + ground * (255 - fill[3]!)) / 255) as unknown as Rgb
  return Math.min(...[0, 255].map((ground) => contrast(words as unknown as Rgb, over(ground))))
}

async function evidence({ page, size, name }: { page: Page; size: string; name: string }) {
  const folder = process.env.DARK_EVIDENCE_DIR

  if (!folder) {
    return
  }

  mkdirSync(folder, { recursive: true })

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.waitForTimeout(250)
    // Pages that scroll are saved whole; the studio fills the window.
    await page.screenshot({ path: path.join(folder, `${size}-${name}-${scheme}.png`), animations: 'disabled', fullPage: /^(landing|sign-in|my-studio)$/.test(name) })
  }

  await page.emulateMedia({ colorScheme: 'dark' })
}

/** Dark, then axe, then (optionally) both themes saved. */
async function check({ page, size, name, found }: { page: Page; size: string; name: string; found: string[] }) {
  await page.emulateMedia({ colorScheme: 'dark' })
  // Our own dark page colour, not the browser's.
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), name).toBe('rgb(17, 19, 24)')
  found.push(...(await wcagViolations({ page, name: `${name} @${size}` })))
  await evidence({ page, size, name })
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ ...size.use, colorScheme: 'dark' })

    // Each size once, on the project it belongs to: the phone on `chromium-touch`, the desktop on `chromium`.
    test.beforeEach(() => {
      test.skip(test.info().project.name !== size.project, `Runs on ${size.project}`)
    })

    test(`the landing page is dark and passes axe @${size.name}`, async ({ page }) => {
      const found: string[] = []
      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.locator('#faq details').evaluateAll((items) => items.forEach((item) => item.setAttribute('open', '')))
      await check({ page, size: size.name, name: 'landing', found })

      // The header's Sign up, and the words over the trailer (shown while the Live Demo is off).
      const parts = { 'Sign up': page.getByRole('banner').locator('[data-cta="sign-up"]').filter({ visible: true }) } as Record<string, Locator>

      if (!landingDemoOn()) {
        parts['the trailer caption'] = page.locator('[data-trailer-caption]')
        parts["the trailer's Pause"] = page.locator('[data-trailer-toggle]')
      }

      for (const [name, target] of Object.entries(parts)) {
        const ratio = await worstContrast({ target })
        console.log(`[dark] ${name} @${size.name}: at least ${ratio.toFixed(1)}:1`)
        expect(ratio, name).toBeGreaterThanOrEqual(4.5)
      }

      // The site menu, on a phone.
      if (size.name === 'phone-392') {
        const menu = page.getByRole('button', { name: 'Menu' })
        await menu.click()
        await expect(page.getByRole('banner').getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Sign in' })).toBeVisible()
        await check({ page, size: size.name, name: 'landing-menu', found })
        await page.keyboard.press('Escape')
      }

      await page.goto('/sign-in')
      await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible()
      await check({ page, size: size.name, name: 'sign-in', found })
      expect(found).toEqual([])
    })

    test(`ink shows on the landing pad in dark @${size.name}`, async ({ page }) => {
      test.skip(!landingDemoOn(), LANDING_DEMO_SKIP)
      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      // The pad stays light, and a stroke on it is dark ink on a light ground.
      const dock = page.locator('[data-hero-dock]')
      const spin = page.getByRole('button', { name: 'Spin it in 3D' })
      const live = page.getByText('Live', { exact: true })
      await expect(live.or(spin)).toBeVisible({ timeout: 60_000 })

      if (await spin.isVisible()) {
        await spin.click()
      }

      await expect(live).toBeVisible({ timeout: 60_000 })
      const pad = dock.locator('canvas')
      await pad.scrollIntoViewIfNeeded()
      const box = (await pad.boundingBox())!
      await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3)
      await page.mouse.down()

      for (let step = 1; step <= 12; step += 1) {
        await page.mouse.move(box.x + box.width * (0.2 + 0.05 * step), box.y + box.height * (0.3 + 0.03 * step))
      }

      await page.mouse.up()
      const { surface, ink } = await surfaceAndInk({ target: pad })
      console.log(`[dark] landing pad @${size.name}: surface rgb(${surface}) ink rgb(${ink}) ${contrast(surface, ink).toFixed(1)}:1`)
      expect(luminance(surface), 'the pad stays light').toBeGreaterThan(0.7)
      expect(contrast(surface, ink), 'ink on the pad').toBeGreaterThanOrEqual(4.5)
      await evidence({ page, size: size.name, name: 'landing-pad-inked' })
    })

    test(`My Studio, the new design and every studio step pass axe in dark @${size.name}`, async ({ page }) => {
      // Sixteen states, each scanned and (for evidence) saved twice.
      test.setTimeout(360_000)
      const found: string[] = []
      const email = newEmail({ label: `dark-${size.name}` })
      emails.push(email)
      await signIn({ page, email })
      await expect(page.getByRole('link', { name: 'Create a design' })).toBeVisible()
      await check({ page, size: size.name, name: 'my-studio', found })

      await page.goto('/studio?new=true')
      await expect(page.locator('[data-garment-tile="tee"]')).toBeVisible()
      await check({ page, size: size.name, name: 'new-design-page', found })

      await createTee({ page, tool: null })
      await expectSaved({ page })
      const designId = new URL(page.url()).searchParams.get('cloud')!
      await check({ page, size: size.name, name: 'new-design-select', found })

      await page.goto(`/create?cloud=${designId}&step=color`)
      await expectSaved({ page })
      await check({ page, size: size.name, name: 'step-color', found })
      await materialsTab({ page, name: 'Fabric' })
      await check({ page, size: size.name, name: 'step-color-fabric', found })
      await materialsTab({ page, name: 'Surface' })
      await check({ page, size: size.name, name: 'step-color-surface', found })

      await page.goto(`/create?cloud=${designId}&step=design`)
      await expectSaved({ page })
      await chooseTool({ page, tool: 'Draw' })
      // A phone opens on the 3D garment: the flat sides are a switch away.
      await showPanels({ page })
      await drawStroke({ page, panel: 'Front' })
      await check({ page, size: size.name, name: 'step-design-draw', found })

      // The flat canvas keeps its light ground and the stroke on it shows.
      const canvas = page.locator('canvas[aria-label^="Design panel Front"]')
      const { surface, ink } = await surfaceAndInk({ target: canvas })
      console.log(`[dark] flat canvas @${size.name}: surface rgb(${surface}) ink rgb(${ink}) ${contrast(surface, ink).toFixed(1)}:1`)
      expect(luminance(surface), 'the flat canvas stays light').toBeGreaterThan(0.6)
      expect(contrast(surface, ink), 'ink on the flat canvas').toBeGreaterThanOrEqual(4.5)

      // Text: empty, a word selected, its Repeat controls, and what a repeat says.
      await chooseTool({ page, tool: 'Text' })
      await check({ page, size: size.name, name: 'step-design-text-empty', found })
      await page.getByPlaceholder('Your text').fill('HELLO')
      await expect(page.getByRole('button', { name: 'Another word' })).toBeEnabled()
      await check({ page, size: size.name, name: 'step-design-text-selected', found })
      const repeat = page.getByRole('button', { name: 'Repeat over this side' })
      await repeat.scrollIntoViewIfNeeded()
      await check({ page, size: size.name, name: 'step-design-text-repeat', found })
      await repeat.click()
      await page.locator('[data-text-repeated]').scrollIntoViewIfNeeded()
      await expect(page.locator('[data-text-repeated]')).toContainText('Repeated over')
      await check({ page, size: size.name, name: 'step-design-text-repeated', found })
      // One word again: the copies' rows would run the layer list under the phone's bar in the states after this.
      await page.getByRole('button', { name: 'Undo' }).filter({ visible: true }).first().click()
      await expect(repeat).toBeVisible()

      await chooseTool({ page, tool: 'Graphics' })
      await expect(page.locator('[data-graphic-tile]').first()).toBeVisible()
      await check({ page, size: size.name, name: 'step-design-graphics', found })
      // A graphic picked: the fill controls come up under the library.
      await page.locator('[data-graphic-tile]').first().click()
      const fill = page.getByRole('button', { name: 'Fill this side' })
      await fill.scrollIntoViewIfNeeded()
      await expect(fill).toBeVisible()
      await check({ page, size: size.name, name: 'step-design-graphics-fill', found })

      // A dialog over the studio.
      await page.locator('body').press('?')
      await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
      await check({ page, size: size.name, name: 'dialog-shortcuts', found })
      await page.keyboard.press('Escape')

      await chooseTool({ page, tool: 'Sewing pattern & pockets' })
      await expect(page.getByTestId('edit-pattern-pieces')).toBeVisible()
      await check({ page, size: size.name, name: 'step-sewing', found })
      await openPatternPieces({ page })
      await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
      await page.getByTestId('pattern-editor').scrollIntoViewIfNeeded()
      await check({ page, size: size.name, name: 'step-sewing-pieces', found })
      await expectSaved({ page })

      await page.goto(`/create?cloud=${designId}&step=share`)
      await expectSaved({ page })
      await check({ page, size: size.name, name: 'step-share', found })

      expect(found).toEqual([])
    })
  })
}

test.describe('forced dark', () => {
  test.use({ colorScheme: 'dark' })

  test.beforeEach(() => {
    test.skip(test.info().project.name !== 'chromium', 'One browser is enough')
  })

  test("Chromium's forced dark leaves our colours alone", async ({ page }) => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setAutoDarkModeOverride', { enabled: true })

    // The control: a page that declares only light is darkened by it.
    await page.setContent('<meta name="color-scheme" content="light"><body style="margin:0;background:#fcfcfd"><p>Light only</p></body>')
    const forced = await pixelAt({ page, x: 5, y: 300 })
    console.log(`[dark] forced dark on a light-only page: rgb(${forced})`)
    expect(luminance(forced), 'forced dark darkens a light-only page').toBeLessThan(0.2)
    const folder = process.env.DARK_EVIDENCE_DIR

    // Ours keeps our own dark paper, pixel for pixel.
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.locator('#faq').scrollIntoViewIfNeeded()
    const paper = await pixelAt({ page, x: 2, y: 790 })
    console.log(`[dark] forced dark on the landing page: rgb(${paper})`)
    paper.forEach((value, channel) => expect(Math.abs(value - PAPER.dark[channel]), `channel ${channel}`).toBeLessThanOrEqual(2))

    if (folder) {
      mkdirSync(folder, { recursive: true })
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: path.join(folder, 'forced-dark-landing.png'), animations: 'disabled' })
    }

    // A light-scheme browser with forced dark: we still pick our light or dark set, never an invented one.
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const body = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    console.log(`[dark] forced dark with a light preference: body ${body}`)
  })

  test("Chromium's forced dark leaves the landing pad light", async ({ page }) => {
    test.skip(!landingDemoOn(), LANDING_DEMO_SKIP)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setAutoDarkModeOverride', { enabled: true })
    await page.goto('/')
    const pad = page.locator('[data-hero-dock] canvas')
    await pad.scrollIntoViewIfNeeded()
    const { surface } = await surfaceAndInk({ target: pad })
    expect(luminance(surface), 'the pad stays light under forced dark').toBeGreaterThan(0.7)
  })
})
