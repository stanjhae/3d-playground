import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { type Page, expect, test } from '@playwright/test'

import { SHOWCASE_DESIGNS, SHOWCASE_HANDLE } from '../src/components/landing/showcase'
import { GARMENTS } from '../src/lib/garments'
import { createGarment } from './blank-design'
import { tapTile } from './garment-step'
import { deleteAccounts, expectSaved, newEmail, openPanel, publishWithPlaceholders, signIn } from './helpers'

/**
 * The landing's "Made in the studio" showcase (`LandingShowcase`).
 *
 * - Always: a design the showcase account (`@flv-studio`) published under a
 *   showcase title opens its page from the landing, and Remix goes through
 *   sign-in to the copy (`RemixButton`), or straight to it when signed in;
 *   Start your own leads to the garment tiles. Placeholder pictures; local stack.
 * - `CAPTURE=showcase`: authors each design in the studio from its recipe
 *   below and saves it as a fixture (`e2e/fixtures/showcase/<id>.json`, the
 *   studio's own document) with its picture (`public/landing/showcase-<id>.webp`).
 * - `PUBLISH_SHOWCASE=1`: publishes the fixtures from the showcase account
 *   on the site under test, as the studio does (its own pictures, in Vote,
 *   remix allowed), so that site's landing links to them. Sign-in is by
 *   code: locally from Mailpit; elsewhere set `SHOWCASE_EMAIL` and
 *   `E2E_CODE_SOURCE=admin` with that site's keys, as docs/e2e.md describes.
 *
 *   CAPTURE=showcase pnpm e2e landing-showcase --project chromium
 *   PUBLISH_SHOWCASE=1 pnpm e2e landing-showcase --project chromium
 */

const FIXTURES = fileURLToPath(new URL('./fixtures/showcase/', import.meta.url))
const PICTURE = (id: string) => fileURLToPath(new URL(`../public/landing/showcase-${id}.webp`, import.meta.url))
const scene = (page: Page) => page.getByRole('img', { name: /^3D preview: / })

type Fixture = { title: string; garment: string; document: unknown }

/** One editor store action (dev server only); `resizeSelected` sets the picked item's size. */
function store({ page, action, args }: { page: Page; action: string; args: Record<string, unknown> }) {
  return page.evaluate(
    async ({ action, args }) => {
      const { useEditorStore } = await import('/src/lib/editor-store.ts')
      const { selectedLayerId, updateLayer } = useEditorStore.getState()

      if (action === 'resizeSelected') {
        return updateLayer({ layerId: selectedLayerId!, patch: args })
      }

      const state = useEditorStore.getState() as unknown as Record<string, (input: unknown) => unknown>
      return state[action]!(args)
    },
    { action, args },
  )
}

type Step = { action: string; args: Record<string, unknown> }
/** Words as the Text tool adds them; `size` then sets their scale, as the Size slider does (they're fitted to the print area when added). */
const text = (content: string, panel: string, x: number, y: number, face: string, color: string, size?: number): Step[] => [
  { action: 'setTextColor', args: { textColor: color } },
  { action: 'addText', args: { content, panel, x, y, face } },
  ...(size ? [{ action: 'resizeSelected', args: { scale: size } }] : []),
]
const graphic = (id: string, panel: string, x: number, y: number): Step => ({ action: 'addGraphic', args: { src: `/graphics/${id}.svg`, panel, x, y } })

/** How each showcase design is made: its garment (the gallery's name), then studio actions in order. */
const RECIPES: Record<string, { garment: string; steps: Step[] }> = {
  'sunday-club': {
    garment: 'Tee',
    steps: [
      { action: 'applyBaseColor', args: { color: '#1f2a44' } },
      { action: 'setBasePattern', args: { patternId: 'stripe' } },
      { action: 'setBaseStyle', args: { colors: ['#1f2a44', '#f3efe6'] } },
      graphic('laurel', 'front', 0.5, 0.4),
      ...text('SUNDAY CLUB', 'front', 0.53, 0.68, 'condensed', '#e0141f', 0.04),
      ...text('EST. 2026', 'back', 0.5, 0.3, 'slab', '#e0141f'),
    ],
  },
  'night-garden': {
    garment: 'Hoodie',
    steps: [
      { action: 'applyBaseColor', args: { color: '#16171b' } },
      graphic('rose', 'front', 0.38, 0.4),
      graphic('leaf-sprig', 'front', 0.62, 0.34),
      graphic('rose', 'back', 0.5, 0.4),
      ...text('Night Garden', 'front', 0.5, 0.66, 'script', '#e8c4b8', 0.045),
    ],
  },
  'harbour-check': {
    garment: 'Bomber jacket',
    steps: [
      { action: 'applyBaseColor', args: { color: '#2f4a6d' } },
      { action: 'setBasePattern', args: { patternId: 'check' } },
      { action: 'setBaseStyle', args: { colors: ['#2f4a6d', '#f3efe6'] } },
      graphic('anchor', 'front', 0.66, 0.34),
      ...text('HARBOUR', 'back', 0.5, 0.35, 'slab', '#f3efe6'),
    ],
  },
  'ember-slip': {
    garment: 'Slip',
    steps: [
      { action: 'applyBaseColor', args: { color: '#6b1d2a' } },
      { action: 'setBaseFabric', args: { fabricId: 'silk' } },
      graphic('flame-rise', 'front', 0.35, 0.2),
      graphic('flame-rise', 'front', 0.65, 0.2),
      graphic('flame-burst', 'back', 0.5, 0.25),
    ],
  },
  'paisley-weekend': {
    garment: 'Shirt & skirt',
    steps: [
      { action: 'applyBaseColor', args: { color: '#8a9a6b' } },
      graphic('paisley', 'front', 0.35, 0.2),
      graphic('paisley', 'front', 0.65, 0.2),
      graphic('paisley', 'front', 0.5, 0.36),
    ],
  },
  'varsity-26': {
    garment: 'Tee',
    steps: [
      { action: 'applyBaseColor', args: { color: '#6b1d2a' } },
      graphic('star-five', 'front', 0.5, 0.3),
      ...text('26', 'front', 0.5, 0.66, 'display', '#f3efe6', 0.24),
      ...text('26', 'back', 0.5, 0.5, 'display', '#f3efe6'),
    ],
  },
}

/** A draft of `garment` (the gallery's name), open in the studio. */
async function newDesign({ page, garment }: { page: Page; garment: string }) {
  const { id } = GARMENTS.find(({ label }) => label === garment)!
  // Its tile, not a blank document, so it has the trims the garment starts with. Saved on its first change.
  await tapTile({ page, garment: id })
  await expect(scene(page)).toBeVisible({ timeout: 60_000 })
}

/** Names the open design, which a draft can't be until its first change has saved it. */
async function nameDesign({ page, title }: { page: Page; title: string }) {
  await expect(page).toHaveURL(/\/create\?.*cloud=[0-9a-f-]+/, { timeout: 30_000 })
  const name = page.getByRole('textbox', { name: 'Design name' })
  await name.fill(title)
  await name.press('Enter')
}

/** The design's picture: the 3D view from the front, so its words read whole, 4:5, as WebP at 480 × 600. */
async function picture({ page, id }: { page: Page; id: string }) {
  await store({ page, action: 'setCameraPreset', args: { cameraPreset: 'front' } })
  await page.waitForTimeout(5_000)
  const box = (await scene(page).boundingBox())!
  const height = Math.min(box.height, (box.width * 5) / 4) * 0.92
  const width = (height * 4) / 5
  const png = await page.screenshot({ clip: { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height } })
  const webp = await page.evaluate(async (data) => {
    const raw = atob(data)
    const input = new Uint8Array(raw.length)
    for (let index = 0; index < raw.length; index += 1) input[index] = raw.charCodeAt(index)
    const bitmap = await createImageBitmap(new Blob([input], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(480, 600)
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, 480, 600)
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.78 })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let binary = ''
    bytes.forEach((byte) => (binary += String.fromCharCode(byte)))
    return btoa(binary)
  }, png.toString('base64'))
  writeFileSync(PICTURE(id), Buffer.from(webp, 'base64'))
}

/** The showcase account's handle, public, so `/api/flp/public/u/flv-studio` lists its designs. */
async function becomeShowcase({ page }: { page: Page }) {
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)
  const response = await page.request.post('/api/flp/profile', {
    headers: { Authorization: `Bearer ${token}` },
    data: { handle: SHOWCASE_HANDLE, profilePublic: true },
  })
  expect(response.ok(), `the showcase handle (${response.status()})`).toBe(true)
}

test.describe('authoring and publishing', () => {
  test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })

  test('author the showcase in the studio', async ({ page }) => {
    test.skip(process.env.CAPTURE !== 'showcase', 'Set CAPTURE=showcase to author the showcase fixtures and pictures')
    test.setTimeout(600_000)
    page.setDefaultTimeout(30_000)
    mkdirSync(FIXTURES, { recursive: true })
    const email = newEmail({ label: 'showcase-author' })

    try {
      await signIn({ page, email })

      for (const design of SHOWCASE_DESIGNS) {
        const recipe = RECIPES[design.id]!
        await newDesign({ page, garment: recipe.garment })

        for (const step of recipe.steps) {
          await store({ page, ...step })
          await page.waitForTimeout(150)
        }

        await store({ page, action: 'selectLayer', args: { selectedLayerId: null } })
        await nameDesign({ page, title: design.title })
        await expectSaved({ page })

        // A face that failed to load draws a stand-in: open it again so the picture has the real one.
        if (await page.getByText('A font could not load').isVisible()) {
          await page.reload()
          await expect(scene(page)).toBeVisible({ timeout: 60_000 })
          await page.waitForTimeout(3_000)
          await expect(page.getByText('A font could not load')).toBeHidden()
        }

        await picture({ page, id: design.id })
        const document = await page.evaluate(async () => {
          const { getCanonicalDocument } = await import('/src/lib/editor-store.ts')
          return getCanonicalDocument()
        })
        const fixture: Fixture = { title: design.title, garment: recipe.garment, document }
        writeFileSync(`${FIXTURES}${design.id}.json`, `${JSON.stringify(fixture, null, 1)}\n`)
      }
    } finally {
      await deleteAccounts({ emails: [email] })
    }
  })

  test('publish the showcase from its account', async ({ page }) => {
    test.skip(!process.env.PUBLISH_SHOWCASE, 'Set PUBLISH_SHOWCASE=1 to publish the showcase on the site under test')
    test.setTimeout(900_000)
    page.setDefaultTimeout(30_000)
    await signIn({ page, email: process.env.SHOWCASE_EMAIL ?? newEmail({ label: 'showcase' }) })
    await becomeShowcase({ page })

    for (const design of SHOWCASE_DESIGNS) {
      const fixture = JSON.parse(readFileSync(`${FIXTURES}${design.id}.json`, 'utf8')) as Fixture
      await newDesign({ page, garment: fixture.garment })
      const loaded = await page.evaluate(async (document) => {
        const { useEditorStore } = await import('/src/lib/editor-store.ts')
        return useEditorStore.getState().hydrateCanonical({ document: document as never })
      }, fixture.document)
      expect(loaded, `${design.id} opens from its fixture`).toBe(true)
      await nameDesign({ page, title: fixture.title })
      await expectSaved({ page })
      await openPanel({ page, name: 'Publish' })
      await page.getByRole('button', { name: 'Publish…' }).click()
      await page.getByRole('radio', { name: /^Everyone/ }).check()
      await page.getByRole('checkbox', { name: 'Let others remix this design' }).check()
      await page.getByRole('button', { name: 'Confirm publish' }).click()
      await expect(page.getByTestId('publication-live')).toBeVisible({ timeout: 120_000 })
    }
  })
})

test('a published showcase design opens its page from the landing, and Remix goes to a copy, through sign-in when signed out', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'showcase-link' })
  const design = SHOWCASE_DESIGNS[0]!

  try {
    await signIn({ page, email })
    await becomeShowcase({ page })
    await createGarment({ page, garment: 'tee' })
    const name = page.getByRole('textbox', { name: 'Design name' })
    await name.fill(design.title)
    await name.press('Enter')
    const slug = await publishWithPlaceholders({ page, allowRemix: true, audience: 'public' })

    // Signed in: Remix opens a copy of it in the studio, and a design not published here leads to the garment tiles.
    const original = new URL(page.url()).searchParams.get('cloud')
    await page.goto('/')
    const ready = page.locator(`[data-showcase-design="${design.id}"][data-published="true"]`)
    await ready.getByRole('link', { name: `Remix this design: ${design.title}`, exact: true }).click()
    await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+/, { timeout: 30_000 })
    expect(new URL(page.url()).searchParams.get('cloud')).not.toBe(original)
    await page.goto('/')
    await page.locator('[data-showcase-design][data-published="false"]').first().getByRole('link', { name: 'Start your own' }).click()
    await expect(page.locator('[data-garment-tile="tee"]')).toBeVisible()

    // Signed out, on the landing.
    await page.context().clearCookies()
    await page.evaluate(() => localStorage.removeItem('flp-auth'))
    await page.goto('/')
    const card = page.locator(`[data-showcase-design="${design.id}"]`)
    await card.scrollIntoViewIfNeeded()
    await expect(card).toHaveAttribute('data-published', 'true')
    await expect(card.locator('a:not([data-showcase-remix])')).toHaveAttribute('href', `/s/${slug}`)
    // The others aren't published here: they offer the studio instead.
    await expect(page.locator('[data-showcase-design][data-published="false"]').first().getByRole('link', { name: 'Start your own' })).toBeVisible()

    await card.getByRole('link', { name: `Remix this design: ${design.title}`, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/sign-in\\?returnTo=${encodeURIComponent(`/s/${slug}?remix=1`).replace(/[?]/g, '\\?')}`))

    await page.goto('/')
    await card.locator('a:not([data-showcase-remix])').click()
    await expect(page).toHaveURL(new RegExp(`/s/${slug}$`))
    await expect(page.getByRole('heading', { name: design.title })).toBeVisible()
  } finally {
    await deleteAccounts({ emails: [email] })
  }
})
