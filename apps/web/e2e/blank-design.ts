import { type Page, expect } from '@playwright/test'

import { createEmptyCanonicalDocument } from '../src/lib/canonical-document'
import { getGarment } from '../src/lib/garments'
import { templateForGarment } from '../src/lib/template-manifest'

/**
 * A blank saved design of `garment`, open on the Garment step. Most specs
 * need a saved design to work in, not the way one is started, so this makes
 * it through the app's own API, as the signed-in account: it counts towards
 * the 20-design cap and goes with the account. `garment-step.ts` has
 * `tapTile`, which drives the real tiles.
 */
export async function createGarment({ page, garment }: { page: Page; garment: string }) {
  const template = templateForGarment({ garmentId: garment })!
  const request = {
    mutationKey: crypto.randomUUID(),
    title: `Untitled ${getGarment({ garmentId: garment }).label.toLowerCase()}`,
    content: createEmptyCanonicalDocument({ templateId: template.id }),
  }
  const created = await page.evaluate(async (body) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch('/api/flp/designs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }, request)
  expect(created.status, JSON.stringify(created.body)).toBe(201)
  await page.goto(`/create?cloud=${created.body.designId}&step=select`)
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=select/)
  await expect(page.locator('[data-studio-part="tools"]')).toBeVisible({ timeout: 30_000 })
}
