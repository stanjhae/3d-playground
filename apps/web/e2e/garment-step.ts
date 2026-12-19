import { type Page, expect } from '@playwright/test'

import { createEmptyCanonicalDocument } from '../src/lib/canonical-document'
import { getGarment } from '../src/lib/garments'
import { templateForGarment } from '../src/lib/template-manifest'
import { type ToolName, chooseTool, expectSaved, startDesign } from './helpers'

/**
 * Ways into a design since the client review of 17 Dec, when My Studio lost
 * its "Create a T-shirt" button: a garment tile opens a draft, and the
 * account gets a design only on its first change (`startDesign`).
 */

/**
 * A blank saved design of `garment`, open on the Garment step. Most specs
 * need a saved design to work in, not the way one is started, so this makes
 * it through the app's own API; `tapTile` drives the real tiles.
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

/** A blank saved T-shirt, with `tool` picked (Draw by default) as a designer would. `tool: null` stays on Garment. */
export async function createTee({ page, tool = 'Draw' }: { page: Page; tool?: ToolName | null }) {
  await createGarment({ page, garment: 'tee' })

  if (tool) {
    await chooseTool({ page, tool })
    await expect(page).toHaveURL(/step=design/)
  }
}

/** The new-design page, then the garment's tile: a draft, with nothing in the account yet. */
export async function tapTile({ page, garment }: { page: Page; garment: string }) {
  await page.goto('/studio?new=true')
  await expect(page.locator(`[data-garment-tile="${garment}"]`)).toBeVisible()
  await startDesign({ page, garment })
}

/** The draft's first change, a word on it, which makes it a design in the account. */
export async function saveDraft({ page, word = 'ONE' }: { page: Page; word?: string }) {
  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill(word)
  // The button, not Enter, which starts a new line on a touch screen.
  await page.getByRole('button', { name: 'Add text' }).click()
  await expect(page).toHaveURL(/\/create\?.*cloud=[0-9a-f-]+/, { timeout: 30_000 })
  await expectSaved({ page })
}

/**
 * Sewing pattern & pockets, then Edit pattern pieces: the design goes into
 * Pattern mode and its pieces open. Answers the question asked first where
 * the garment's shape changes or its trims are set aside.
 */
export async function openPatternPieces({ page }: { page: Page }) {
  await chooseTool({ page, tool: 'Sewing pattern & pockets' })
  await page.getByTestId('edit-pattern-pieces').getByRole('button', { name: 'Edit pattern pieces' }).click()
  const editor = page.getByTestId('pattern-editor')
  const agree = page.getByRole('dialog', { name: 'Edit the pattern pieces?' }).getByRole('button', { name: 'Edit the pieces' })
  await expect(editor.or(agree).first()).toBeVisible({ timeout: 30_000 })

  if (await agree.isVisible()) {
    await agree.click()
  }

  await expect(editor).toBeVisible({ timeout: 30_000 })
  return editor
}

/** The sketch editor, from a blank tee's Edit sketch step (the only way in since 17 Dec). */
export async function openSketchStudio({ page }: { page: Page }) {
  await createTee({ page, tool: 'Edit sketch' })
  await page.getByTestId('sketch-entry').getByRole('button', { name: /sketch$/ }).click()
}
