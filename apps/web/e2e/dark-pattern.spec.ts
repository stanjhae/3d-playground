import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { type Locator, type Page, expect, test } from '@playwright/test'

import { publishTee, wcagViolations } from './a11y'
import { openPatternPieces, openSketchStep } from './garment-step'
import { createTee, deleteAccounts, expectSaved, newEmail, openPanel, signIn, startDesign } from './helpers'

/**
 * The signed-in pages `dark-theme.spec.ts` doesn't reach, scanned by axe in
 * dark (WCAG 2.2 AA): the Pattern editor with each build tool selected and
 * an import taken to its last step, then My Studio with designs in it, a
 * share page, Vote and Ranking; and Edit sketch and the colour palette with
 * its custom picker. The editor's selected buttons were near-black on grey
 * in dark (Dec 2026), which nothing scanned. Axe doesn't read drawings, so
 * Edit sketch's pictures are measured here too.
 *
 * Each state's findings are gathered, so one run lists all of them.
 * `DARK_EVIDENCE_DIR=<folder>` also saves each state there.
 */

const SIZES = [
  { name: 'phone-392', use: { viewport: { width: 392, height: 851 }, hasTouch: true, isMobile: true } },
  { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
] as const

/** Not the theme's: the body map shows "L arm" and is named "Left arm", in light too (WCAG 2.5.3). Remove once it is fixed. */
const KNOWN = /^pattern-place-on-body .* label-content-name-mismatch /

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** Scans the page as it stands, and saves it when evidence is asked for. */
function scanner({ page, size, found }: { page: Page; size: string; found: string[] }) {
  return async (name: string) => {
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), `${name} is dark`).toBe('rgb(17, 19, 24)')
    found.push(...(await wcagViolations({ page, name: `${name} @${size}` })).filter((line) => !KNOWN.test(line)))

    if (process.env.DARK_EVIDENCE_DIR) {
      mkdirSync(process.env.DARK_EVIDENCE_DIR, { recursive: true })
      await page.screenshot({ path: path.join(process.env.DARK_EVIDENCE_DIR, `${size}-${name}.png`), animations: 'disabled', scale: 'css' })
    }
  }
}

/**
 * Contrast of a drawing's line or words with what is painted behind the
 * drawing: the nearest opaque ground among its ancestors.
 */
async function drawnContrast({ mark, paint }: { mark: Locator; paint: 'stroke' | 'fill' }) {
  return mark.evaluate((node, property) => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const rgba = (color: string) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data]
    }
    const luminance = (color: number[]) => {
      const [r, g, b] = color.slice(0, 3).map((value) => {
        const c = value / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    let ground: Element | null = node.closest('svg')

    while (ground && rgba(getComputedStyle(ground).backgroundColor)[3] !== 255) {
      ground = ground.parentElement
    }

    const behind = luminance(rgba(getComputedStyle(ground ?? document.body).backgroundColor))
    const drawn = luminance(rgba(getComputedStyle(node)[property]))
    return (Math.max(behind, drawn) + 0.05) / (Math.min(behind, drawn) + 0.05)
  }, paint)
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ ...size.use, colorScheme: 'dark' })

    test(`the Pattern editor's tools and import pass axe in dark @${size.name}`, async ({ page }) => {
      test.skip(
        (process.env.VITE_FLP_PATTERN_IMPORT !== 'true' || process.env.VITE_FLP_PATTERN_BUILD !== 'true') && (process.env.E2E_FLAGS ?? 'all') !== 'all',
        'Pattern build or import is off',
      )
      test.setTimeout(300_000)
      const found: string[] = []
      const scan = scanner({ page, size: size.name, found })
      const email = newEmail({ label: `dark-pattern-${size.name}` })
      emails.push(email)
      await signIn({ page, email })
      await createTee({ page, tool: null })
      await expectSaved({ page })
      await openPatternPieces({ page })
      await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })

      const build = page.getByTestId('pattern-build')
      const tools = build.getByRole('group', { name: 'Build tools' })

      for (const button of await tools.getByRole('button').all()) {
        const label = (await button.textContent())!.trim()
        await button.click()
        await expect(button).toHaveAttribute('aria-pressed', 'true')
        await button.scrollIntoViewIfNeeded()
        await scan(`pattern-${label.toLowerCase().replaceAll(' ', '-')}`)
      }

      // Import is the last tool, so it is open: on through its steps and their main buttons.
      await page.getByTestId('pattern-import').locator('input[type="file"]').setInputFiles('src/lib/pattern-import/fixtures/seamly2d-skirt.dxf')
      const next = page.getByTestId('pattern-import-roles').getByRole('button', { name: 'Next: seams' })
      await next.scrollIntoViewIfNeeded()
      await scan('pattern-import-pieces')
      await next.click()
      const use = page.getByTestId('pattern-import-seams').getByRole('button', { name: 'Use this pattern' })
      await use.scrollIntoViewIfNeeded()
      await scan('pattern-import-seams')

      expect(found).toEqual([])
    })

    test(`My Studio with designs, a share page, Vote and Ranking pass axe in dark @${size.name}`, async ({ page, request }) => {
      test.setTimeout(240_000)
      const found: string[] = []
      const scan = scanner({ page, size: size.name, found })
      const email = newEmail({ label: `dark-pages-${size.name}` })
      emails.push(email)
      await signIn({ page, email })
      const { slug, token } = await publishTee({ page, request })
      // A public profile, so the design's byline is a link inside muted words.
      // A short name: axe only takes a link for part of a line when the words around it are longer.
      const handle = `dark-${size.use.viewport.width}-${Date.now().toString(36)}`
      const profile = await request.post('/api/flp/profile', { headers: { Authorization: `Bearer ${token}` }, data: { handle, displayName: 'Jo', profilePublic: true } })
      expect(profile.status()).toBe(200)

      await page.goto('/studio')
      await expect(page.getByRole('listitem').first()).toBeVisible()
      await scan('my-studio-with-designs')

      await page.goto(`/s/${slug}`)
      await expect(page.getByRole('group', { name: 'Share', exact: true })).toBeVisible()
      await scan('share-page')

      await page.goto('/vote')
      await expect(page.getByRole('heading', { name: 'Vote', exact: true })).toBeVisible()
      await scan('vote')

      await page.goto('/ranking')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.getByTestId('design-byline').locator(`a[href$="${handle}"]`)).toHaveText('Jo')
      await scan('ranking')

      expect(found).toEqual([])
    })

    test(`Edit sketch passes axe in dark, and its drawings show @${size.name}`, async ({ page }) => {
      test.skip(process.env.VITE_FLP_SKETCH !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all', 'Edit sketch is off')
      test.setTimeout(240_000)
      const found: string[] = []
      const scan = scanner({ page, size: size.name, found })
      const email = newEmail({ label: `dark-sketch-${size.name}` })
      emails.push(email)
      await signIn({ page, email })
      // A hood can't be drawn back as one outline, so a hoodie's sketch starts blank.
      await startDesign({ page, garment: 'hoodie' })
      const studio = await openSketchStep({ page })
      await expect(studio.getByTestId('sketch-choose-first')).toBeVisible()
      await scan('sketch-choose-first')
      const surface = studio.getByTestId('sketch-surface')
      await expect(surface).toHaveCSS('background-color', 'rgb(255, 255, 255)')

      // Each method: its sentence and tools, and the little picture of its gesture.
      for (const tab of await studio.getByRole('tab').all()) {
        const label = (await tab.textContent())!.trim().toLowerCase()
        await tab.click()
        await expect(tab).toHaveAttribute('aria-selected', 'true')
        const loop = studio.getByTestId('sketch-method-loop')

        if (!(await loop.isVisible())) {
          await studio.getByTestId('sketch-method-help').click()
        }

        const gesture = await loop.getAttribute('data-gesture')
        await scan(`sketch-${label}`)

        // Draw's line and Points' line lie on the panel; a traced photo brings its own ground.
        if (gesture === 'stroke' || gesture === 'drag') {
          expect(await drawnContrast({ mark: loop.locator('path').first(), paint: 'stroke' }), `${label}'s picture`).toBeGreaterThanOrEqual(3)
        }
      }

      await studio.getByRole('button', { name: 'Boxy tee' }).click()
      const preview = studio.getByTestId('sketch-pattern-preview')
      await expect(preview).toBeVisible()
      await scan('sketch-example')
      expect(await drawnContrast({ mark: studio.getByTestId('sketch-path'), paint: 'stroke' }), 'the outline').toBeGreaterThanOrEqual(4.5)
      expect(await drawnContrast({ mark: preview.locator('text').first(), paint: 'fill' }), "a piece's name").toBeGreaterThanOrEqual(4.5)
      await preview.scrollIntoViewIfNeeded()
      await scan('sketch-pattern-preview')
      expect(found).toEqual([])
    })

    test(`the colour palette, its recents and the custom picker pass axe in dark @${size.name}`, async ({ page }) => {
      test.setTimeout(180_000)
      const found: string[] = []
      const scan = scanner({ page, size: size.name, found })
      const email = newEmail({ label: `dark-palette-${size.name}` })
      emails.push(email)
      await signIn({ page, email })
      await createTee({ page, tool: null })
      await expectSaved({ page })
      await openPanel({ page, name: 'Colour & fabric' })
      const palette = page.locator('[data-colour-choice]').filter({ visible: true }).first()
      await palette.getByRole('button', { name: 'Tints & shades' }).click()
      await expect(palette.getByRole('grid')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
      await scan('palette-tints')

      await palette.getByRole('button', { name: /more colours$/ }).click()
      const hex = palette.getByRole('textbox', { name: /hex$/ })
      await hex.scrollIntoViewIfNeeded()
      await scan('palette-picker')
      await hex.fill('not a colour')
      await hex.press('Enter')
      await expect(palette.getByRole('alert')).toBeVisible()
      await palette.getByRole('alert').scrollIntoViewIfNeeded()
      await scan('palette-picker-error')
      await hex.fill('#1a2b3c')
      await hex.press('Enter')
      await palette.getByRole('button', { name: 'Back to colours' }).click()
      const recent = palette.getByRole('rowgroup', { name: 'Recent colours' })
      await expect(recent.getByRole('button')).not.toHaveCount(0)
      await recent.scrollIntoViewIfNeeded()
      await scan('palette-recents')
      expect(found).toEqual([])
    })
  })
}
