import { devices, expect, type Page, test } from '@playwright/test'

import { barEntryIds, deleteAccounts, entryLabel, newEmail, openEntry, signIn, startDesign } from './helpers'

/**
 * The step bar of the client review (17 Dec; `studio-entries.ts`): one
 * order on the desktop rail and the phone bar; on the client's 392 px phone
 * it scrolls sideways with the current entry in view, every entry 44 px to
 * tap and no label cut; advanced entries carry an asterisk and their panels
 * a written "Advanced" tag; Next walks past them and offers "Advanced
 * steps" from Upload. Starts from a garment tap, so it uses no design slot.
 *
 * `EVIDENCE_DIR` saves screenshots of the rail and the bar.
 */

const emails: string[] = []
test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const EVIDENCE = process.env.EVIDENCE_DIR

async function evidence({ page, name }: { page: Page; name: string }) {
  if (EVIDENCE) {
    await page.screenshot({ path: `${EVIDENCE}/${name}.png` })
  }
}

const { defaultBrowserType: _browser, ...PHONE } = devices['Pixel 7']

async function start({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await startDesign({ page, garment: 'tee' })
}

/** The rail's (or the bar's) ids, in the order they are drawn. */
function drawnIds({ page }: { page: Page }) {
  return page
    .getByRole('navigation', { name: 'Studio' })
    .locator('[data-rail-entry]:not([data-rail-entry="more"]):not([data-rail-entry="mood-board"])')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.railEntry))
}

test.describe('on the client’s phone (392 px)', () => {
  test.use({ ...PHONE, viewport: { width: 392, height: 850 } })

  test('the bar holds every entry in order, scrolls, keeps the current one in view, and cuts no label', async ({ page }) => {
    test.setTimeout(150_000)
    await start({ page, label: 'step-bar-phone' })
    const scroller = page.locator('[data-bar-scroller]')
    await expect(scroller).toBeVisible()
    expect(await drawnIds({ page })).toEqual(barEntryIds())
    await evidence({ page, name: 'phone-392-garment' })

    // Each entry 44 px or more to tap, and its words whole.
    for (const id of barEntryIds()) {
      const entry = scroller.locator(`[data-rail-entry="${id}"]`)
      const box = (await entry.boundingBox())!
      expect(box.width, id).toBeGreaterThanOrEqual(44)
      expect(box.height, id).toBeGreaterThanOrEqual(44)
      const clipped = await entry.evaluate((node) => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1)
      expect(clipped, `${id} label is cut`).toBe(false)
    }

    const fit = await scroller.evaluate((node) => ({ scrollWidth: node.scrollWidth, clientWidth: node.clientWidth }))
    expect(fit.scrollWidth).toBeGreaterThan(fit.clientWidth)

    // Each entry opened from the far end comes into view whole.
    for (const id of [...barEntryIds()].reverse()) {
      await openEntry({ page, id, tap: true })
      const entry = scroller.locator(`[data-rail-entry="${id}"]`)
      await expect(async () => {
        const bar = (await scroller.boundingBox())!
        const box = (await entry.boundingBox())!
        expect(box.x).toBeGreaterThanOrEqual(bar.x - 1)
        expect(box.x + box.width).toBeLessThanOrEqual(bar.x + bar.width + 1)
      }).toPass({ timeout: 5_000 })
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)

    if (barEntryIds().includes('sewing')) {
      await openEntry({ page, id: 'sewing', tap: true })
      await evidence({ page, name: 'phone-392-advanced-sewing' })
    }

    await openEntry({ page, id: 'upload', tap: true })
    await evidence({ page, name: 'phone-392-upload-next' })
  })
})

test.describe('on a desktop', () => {
  test.skip(({ hasTouch }) => hasTouch, 'The phone has its own test')
  test.use({ viewport: { width: 1366, height: 768 } })

  test('the rail has the bar’s order; advanced entries say so; Next walks past them', async ({ page }) => {
    test.setTimeout(150_000)
    await start({ page, label: 'step-bar-desktop' })
    expect(await drawnIds({ page })).toEqual(barEntryIds())
    await evidence({ page, name: 'desktop-1366-garment' })

    // Only the current entry is highlighted: Graphics wears no flare or dot.
    const rail = page.getByRole('navigation', { name: 'Studio' })
    await expect(rail.locator('[data-new-dot]')).toHaveCount(0)

    // Next walks the basic entries, and from Upload goes to Publish.
    await openEntry({ page, id: 'upload' })
    const tools = page.locator('[data-studio-part="tools"]')
    await expect(tools.getByRole('button', { name: 'Next: Publish' })).toBeVisible()
    const advanced = barEntryIds().filter((id) => id === 'sketch' || id === 'sewing')
    const link = tools.getByRole('button', { name: 'Advanced steps', exact: true })

    if (advanced.length === 0) {
      await expect(link).toHaveCount(0)
      return
    }

    await evidence({ page, name: 'desktop-1366-upload-next' })

    for (const id of advanced) {
      const entry = rail.locator(`[data-rail-entry="${id}"]`)
      await expect(entry).toHaveAttribute('aria-label', `${entryLabel({ id })}, advanced`)
      await expect(entry).toContainText('*')
    }

    // "Advanced steps" opens the first; its panel says it is advanced, and can be skipped.
    await link.click()
    const first = advanced[0]!
    await expect(rail.locator(`[data-rail-entry="${first}"]`)).toHaveAttribute('aria-checked', 'true')
    const panel = page.getByRole('region', { name: `${entryLabel({ id: first })}, advanced` })
    await expect(panel).toBeVisible()
    await expect(panel.getByText('Advanced', { exact: true })).toBeVisible()
    await expect(panel.getByText('For experienced designers. You can skip this step.')).toBeVisible()
    await evidence({ page, name: `desktop-1366-advanced-${first}` })

    // From an advanced entry Next goes through the rest, then Publish.
    const rest = [...advanced.slice(1), 'publish' as const]
    await expect(tools.getByRole('button', { name: `Next: ${entryLabel({ id: rest[0]! })}` })).toBeVisible()

    // Nothing was saved: opening panels is not a change.
    await expect(page).not.toHaveURL(/cloud=/)
  })
})
