import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { type Page, expect, test } from '@playwright/test'

import { publishTee, wcagViolations } from './a11y'
import { createTee, deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * The signed-in pages `dark-theme.spec.ts` doesn't reach, scanned by axe in
 * dark (WCAG 2.2 AA): the Pattern editor with each build tool selected and
 * an import taken to its last step, then My Studio with designs in it, a
 * share page, Vote and Ranking. The editor's selected buttons were
 * near-black on grey in dark (Dec 2026), which nothing scanned.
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
      await page.getByRole('switch', { name: 'Pattern', exact: true }).click()
      await expect(page.getByTestId('pattern-editor')).toBeVisible({ timeout: 30_000 })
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
  })
}
