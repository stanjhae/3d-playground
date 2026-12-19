import { type Page, expect, test } from '@playwright/test'

import { createTee } from './garment-step'
import { chooseTool, deleteAccounts, expectSaved, materialsTab, newEmail, openPanel, signIn } from './helpers'

/**
 * Studio chrome from the collaborator's review (5 Dec), at their laptop's
 * 1366×768: the Layers & history dock folds the first time Graphics opens
 * (point 6) so the library shows at least three rows; a hand toggle wins
 * and is kept; Graphics no longer wears the flare or a "new" dot (client
 * review, 17 Dec: only the current step is highlighted); the Materials panel has Colour, Fabric and Surface tabs
 * (point 15).
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test.use({ viewport: { width: 1366, height: 768 } })

async function freshDevice({ page }: { page: Page }) {
  // The suite's storage holds the dock open; this spec starts as a new visitor would.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('studio-chrome-fresh')) {
      sessionStorage.setItem('studio-chrome-fresh', '1')
      localStorage.removeItem('flv.studio.layersDock')
      localStorage.removeItem('flv.studio.graphicsSeen')
      localStorage.removeItem('flv.studio.materialsTab')
    }
  })
}

async function newTee({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
}

/** Rows of Graphics tiles wholly in view in the tool column. */
function fullRowsOfTiles({ page }: { page: Page }) {
  return page.evaluate(() => {
    const list = document.querySelector('[aria-label="Graphics library"]')!
    const tools = document.querySelector('[data-studio-part="tools"]')!.getBoundingClientRect()
    const box = list.getBoundingClientRect()
    const top = Math.max(box.top, tools.top)
    const bottom = Math.min(box.bottom, tools.bottom)
    const rows = new Set<number>()
    for (const tile of list.querySelectorAll(':scope > li')) {
      const rect = tile.getBoundingClientRect()
      if (rect.top >= top - 1 && rect.bottom <= bottom + 1) {
        rows.add(Math.round(rect.top))
      }
    }
    return rows.size
  })
}

test('the Layers dock folds on the first Graphics visit, shows three rows of tiles, and a hand toggle is kept', async ({ page }) => {
  test.setTimeout(120_000)
  await freshDevice({ page })
  await newTee({ page, label: 'chrome-dock' })

  const graphics = page.getByRole('radiogroup', { name: 'Tools' }).getByRole('radio', { name: 'Graphics', exact: true })
  // Only the current step is highlighted (17 Dec): no orange flare, no "new" dot.
  const dot = graphics.locator('[data-new-dot]')
  await expect(graphics).toBeVisible()
  await expect(dot).toHaveCount(0)
  await expect(graphics).not.toHaveClass(/flare/)

  const header = page.locator('[data-studio-part="layers"]').getByRole('button', { name: 'Layers & history' })
  await expect(header).toHaveAttribute('aria-expanded', 'true')

  await chooseTool({ page, tool: 'Graphics' })
  await expect(dot).toHaveCount(0)
  await expect(header).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('[data-studio-part="layers"]')).toHaveCSS('height', '40px')
  await expect.poll(() => fullRowsOfTiles({ page })).toBeGreaterThanOrEqual(3)
  await page.screenshot({ path: 'test-results/studio-chrome-graphics-1366.png' })

  // Opened by hand, it stays open on the next Graphics visit and after a reload.
  await header.click()
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  await chooseTool({ page, tool: 'Draw' })
  await chooseTool({ page, tool: 'Graphics' })
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  await page.reload()
  await expectSaved({ page })
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  await expect(dot).toHaveCount(0)
})

test('Materials has Colour, Fabric and Surface tabs, and the last one is kept', async ({ page }) => {
  test.setTimeout(120_000)
  await freshDevice({ page })
  await newTee({ page, label: 'chrome-materials' })
  await openPanel({ page, name: 'Colour & fabric' })

  await expect(page.getByRole('heading', { name: 'Colour & fabric' })).toBeVisible()
  const tabs = page.getByRole('tablist', { name: 'Materials' }).getByRole('tab')
  await expect(tabs).toHaveText(['Colour', 'Fabric', 'Surface'])
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('fabric-chooser')).toHaveCount(0)

  // The arrow keys move between tabs, as in any tab list.
  await tabs.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(tabs.nth(1)).toBeFocused()
  await expect(page.getByTestId('fabric-chooser')).toBeVisible()

  await materialsTab({ page, name: 'Surface' })
  await page.getByRole('group', { name: 'Surface' }).getByRole('button', { name: 'None' }).click()
  await expect(page.getByTestId('garment-material')).toHaveAttribute('data-detail', 'none')

  await page.reload()
  await expectSaved({ page })
  await expect(page.getByRole('tablist', { name: 'Materials' }).getByRole('tab', { name: 'Surface' })).toHaveAttribute('aria-selected', 'true')
})

test('the mood board shows only in a build with it on', async ({ page }) => {
  test.setTimeout(90_000)
  await newTee({ page, label: 'chrome-mood' })
  const on = (process.env.E2E_FLAGS ?? 'all') === 'all' || process.env.VITE_FLP_MOOD_BOARD === 'true'
  await expect(page.getByRole('navigation', { name: 'Studio' }).locator('[data-rail-entry="mood-board"]')).toHaveCount(on ? 1 : 0)
})
