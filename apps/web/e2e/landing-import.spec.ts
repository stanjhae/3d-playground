import { type Page, expect, test } from '@playwright/test'

import { createEmptyDocument } from '../src/lib/design-document'
import { TINY_JPEG } from '../src/lib/image-fixtures'
import { LANDING_HANDOFF_KEY, serializeLandingHandoff } from '../src/lib/landing-handoff'
import { cloudDesignCount, deleteAccounts, newEmail, signIn, startDesign } from './helpers'

/** A design left over from the landing page's Live Demo (off on beta since 17 Dec). */

const emails: string[] = []
test.afterAll(async () => {
  await deleteAccounts({ emails })
})

// What the landing page stores when someone moves to the studio: a design
// with one real image, inline. Built here with the app's own modules, so it
// runs against the dev server, a preview build or a deployment alike.
async function storeLandingDesign({ page }: { page: Page }) {
  const document = createEmptyDocument({ garmentId: 'tee' })
  document.layers.push({
    id: 'mark-landing',
    kind: 'graphic',
    panel: 'front',
    // A real image, so the server's validation accepts it.
    src: `data:image/jpeg;base64,${Buffer.from(TINY_JPEG).toString('base64')}`,
    x: 0.5,
    y: 0.5,
    scale: 0.3,
    rotation: 0,
    opacity: 1,
    visible: true,
  })
  const handoff = serializeLandingHandoff({ garmentId: 'tee', document })
  await page.evaluate(([key, value]) => sessionStorage.setItem(key, value), [LANDING_HANDOFF_KEY, handoff] as const)
  await page.reload()
}

test('a waiting landing sketch never lands in a design started from a tile: picking a garment clears it', async ({ page }) => {
  const email = newEmail({ label: 'landing-fresh' })
  emails.push(email)
  await signIn({ page, email })
  await storeLandingDesign({ page })

  // My Studio no longer offers it (client review, 17 Dec).
  await expect(page.getByRole('link', { name: 'Create a design' })).toBeVisible()
  await expect(page.getByText('home-page sketch', { exact: false })).toHaveCount(0)
  await page.getByRole('link', { name: 'Create a design' }).click()
  await startDesign({ page, garment: 'tee' })
  expect(await page.evaluate((key) => sessionStorage.getItem(key), LANDING_HANDOFF_KEY)).toBeNull()
  await expect(page.locator('[data-layer-row]')).toHaveCount(0)
  expect(await cloudDesignCount({ page })).toBe(0)
})
