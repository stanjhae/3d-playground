import { gunzipSync } from 'node:zlib'

import { type Page, type Request, expect, test } from '@playwright/test'

import { deleteAccounts, newEmail, signIn } from './helpers'

/**
 * What a production build actually sends to PostHog (14 Dec): the landing
 * demo, Start creating, Draw on the Orbit view and a refused sketch, read
 * from the outgoing batches. Every PostHog request is answered here, so
 * nothing reaches a real project. Needs a build with a PostHog key:
 * `VITE_POSTHOG_KEY=phc_e2e E2E_SERVER=preview pnpm exec playwright test posthog-delivery`.
 *
 * posthog-js drops every event from a browser it takes for a bot
 * (`navigator.webdriver`, a HeadlessChrome brand), so the page is told it is
 * neither; without that, nothing is sent at all.
 */

test.skip(!process.env.VITE_POSTHOG_KEY, 'Needs a build with VITE_POSTHOG_KEY (any value: requests are intercepted)')

type Sent = { event: string; properties: Record<string, unknown> }

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

function decode(request: Request): Sent[] {
  const buffer = request.postDataBuffer()

  if (!buffer) {
    return []
  }

  let text = buffer[0] === 0x1f && buffer[1] === 0x8b ? gunzipSync(buffer).toString() : buffer.toString()

  if (text.startsWith('data=')) {
    text = Buffer.from(decodeURIComponent(text.slice(5)), 'base64').toString()
  }

  try {
    const body = JSON.parse(text)
    return Array.isArray(body) ? body : (body.batch ?? [body])
  } catch {
    return []
  }
}

async function capturePosthog(page: Page) {
  const sent: Sent[] = []
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false })
    Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined })
  })
  await page.route(/posthog\.com/, async (route) => {
    if (route.request().method() === 'POST') {
      sent.push(...decode(route.request()))
    }

    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })
  return {
    sent,
    named: (name: string) => sent.filter((event) => event.event === name).map((event) => event.properties),
  }
}

test('the landing demo and Start creating reach PostHog', async ({ page }) => {
  test.skip(process.env.VITE_FLP_LANDING_DEMO !== 'true', 'The landing demo is off (VITE_FLP_LANDING_DEMO): run with E2E_FLAGS=every')
  const posthog = await capturePosthog(page)
  await page.goto('/')
  const dock = page.locator('[data-hero-dock]')
  const spin = page.getByRole('button', { name: 'Spin it in 3D' })
  const live = page.getByText('Live', { exact: true })
  await expect(live.or(spin)).toBeVisible({ timeout: 60_000 })

  await dock.getByRole('textbox', { name: 'Type a word' }).fill('Hello')
  await dock.getByRole('button', { name: 'Add Crown' }).click()
  await page.locator('main').getByRole('link', { name: 'Start creating' }).first().click()
  await expect(page).toHaveURL(/\/create/)

  await expect.poll(() => posthog.named('landing_cta_clicked'), { timeout: 30_000 }).toEqual([expect.objectContaining({ source: 'hero' })])
  const actions = posthog.named('landing_demo_used').map((properties) => properties.action)
  expect(actions).toEqual(expect.arrayContaining(['word_typed', 'graphic_added']))
  expect(posthog.named('viewed_demo')).toHaveLength(1)
  // Never the word typed.
  expect(JSON.stringify(posthog.sent)).not.toContain('Hello')
})

test('the landing and its Start creating reach PostHog without the demo', async ({ page }) => {
  test.skip(process.env.VITE_FLP_LANDING_DEMO === 'true', 'The trailer shows only with the landing demo off')
  const posthog = await capturePosthog(page)
  await page.goto('/')
  await expect(page.locator('[data-hero-trailer]')).toBeVisible()
  await page.locator('main').getByRole('link', { name: 'Start creating' }).first().click()
  await expect(page).toHaveURL(/\/create/)

  await expect.poll(() => posthog.named('landing_cta_clicked'), { timeout: 30_000 }).toEqual([expect.objectContaining({ source: 'hero' })])
  expect(posthog.named('viewed_demo')).toHaveLength(1)
  expect(posthog.named('landing_demo_used')).toEqual([])
})

test('Draw on the Orbit view reaches PostHog as draw_on_orbit', async ({ page }) => {
  const posthog = await capturePosthog(page)
  await page.goto('/create?step=design')
  await page.getByRole('radio', { name: 'Draw', exact: true }).first().click()
  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Orbit', exact: true }).click()
  const scene = page.locator('canvas[data-engine]').first()
  await expect(scene).toBeVisible({ timeout: 60_000 })
  await page.waitForTimeout(1500)
  const box = (await scene.boundingBox())!
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(centre.x, centre.y)
  await page.mouse.down()

  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(centre.x + step * 10, centre.y)
  }

  await page.mouse.up()
  await expect.poll(() => posthog.named('draw_on_orbit').length, { timeout: 30_000 }).toBe(1)
})

test('a refused sketch reaches PostHog as sketch_refused, by its code', async ({ page }) => {
  test.skip(process.env.VITE_FLP_SKETCH !== 'true', 'Draw a garment is off')
  test.setTimeout(120_000)
  const posthog = await capturePosthog(page)
  const email = newEmail({ label: 'posthog-delivery' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByTestId('draw-garment-open').first().click()
  const studio = page.getByTestId('sketch-studio')
  await studio.getByRole('button', { name: 'Boxy tee' }).click()
  // The hem's outer corner pulled in until the hem is too narrow.
  await studio.locator('[data-sketch-point="8"]').focus()

  for (let i = 0; i < 10; i += 1) {
    await page.keyboard.press('Shift+ArrowLeft')
  }

  await expect(studio.getByTestId('sketch-refusal')).toContainText('Hem:')
  await expect.poll(() => posthog.named('sketch_refused'), { timeout: 30_000 }).toEqual([expect.objectContaining({ reason: expect.stringMatching(/^[a-z-]+$/) })])
})
