import { expect, test } from '@playwright/test'

import { chooseTool } from './helpers'

/**
 * The studio when its downloads fail or crawl (beta audit, 10 Dec: P1-1,
 * P1-2, P1-3, P2-8): a code-split tool that fails stays a failure of that
 * tool, with Retry; a garment model that fails says so and retries, never
 * blaming the device; a slow model shows a loader over the stage.
 */

const STAGE = '[aria-busy]'
/** A cold dev server compiles the studio and three.js on first use. */
const FIRST_LOAD = { timeout: 60_000 }

test('a tool whose code fails to download shows Retry in its place, and the studio carries on', async ({ page }) => {
  // The dev server and the build name the chunk differently; both have SectionFill in the URL.
  await page.route(/SectionFill/, (route) => route.abort('internetdisconnected'))
  await page.goto('/create')
  await expect(page.getByRole('heading', { level: 1 })).toBeAttached(FIRST_LOAD)
  await chooseTool({ page, tool: 'Graphics' })

  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t load this tool.' })).toBeVisible()
  await expect(page.getByText('Something went wrong')).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Graphics library' })).toBeVisible()

  await page.unroute(/SectionFill/)
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(page.getByText('Couldn’t load this tool.')).toHaveCount(0)
})

test('a garment model that fails to download says so, not that the device can’t show 3D, and Retry brings it back', async ({
  page,
}) => {
  let failing = true
  await page.route(/\.glb(\?|$)/, (route) => (failing ? route.abort('failed') : route.continue()))
  await page.goto('/create')

  await expect(page.getByText('Couldn’t load the garment')).toBeVisible(FIRST_LOAD)
  await expect(page.getByText('3D preview unavailable')).toHaveCount(0)

  failing = false
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(page.getByText('Couldn’t load the garment')).toHaveCount(0)
  await expect(page.getByRole('img', { name: '3D preview' })).toBeVisible()
  await expect(page.locator(`${STAGE}[aria-busy="true"]`)).toHaveCount(0, { timeout: 15_000 })
})

test('while the garment model downloads, the stage says what is loading and is marked busy', async ({ page }) => {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(/\.glb(\?|$)/, async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/create')

  await expect(page.getByTestId('stage-loader')).toContainText('Loading the tee…', FIRST_LOAD)
  await expect(page.locator(`${STAGE}[aria-busy="true"]`)).toHaveCount(1)

  release()
  await expect(page.getByTestId('stage-loader')).toHaveCount(0, { timeout: 15_000 })
  await expect(page.locator(`${STAGE}[aria-busy="true"]`)).toHaveCount(0)
})

test('the landing’s rails (the studio strip, the feature cards) take keyboard focus only where they scroll sideways (P2-10)', async ({ page }) => {
  const rails = page.locator('ul.flv-rail')

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible(FIRST_LOAD)
  // A grid taller than the screen: a focus stop there sat half under the header.
  await expect(rails).toHaveCount(2)
  for (const rail of await rails.all()) await expect(rail).not.toHaveAttribute('tabindex')

  await page.setViewportSize({ width: 390, height: 844 })
  for (const rail of await rails.all()) await expect(rail).toHaveAttribute('tabindex', '0')
})

test('the studio has one page heading, naming the garment', async ({ page }) => {
  await page.goto('/create')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Design studio: /, FIRST_LOAD)
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
})
