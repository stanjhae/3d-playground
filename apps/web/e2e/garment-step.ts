import { type Page, expect } from '@playwright/test'

import { chooseTool, createTee, expectSaved, openEntry, startDesign } from './helpers'

/**
 * Ways into a design since the client review of 17 Dec, when My Studio lost
 * its "Create a T-shirt" button: a garment tile opens a draft, and the
 * account gets a design only on its first change (`startDesign`).
 */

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

/**
 * The sketch editor, in a blank tee's Edit sketch step (the only way in
 * since 17 Dec: My Studio's link and the Garment step's button, which opened
 * it as a dialog, are gone). It opens on the tee's own outline. Returns the step.
 */
export async function openSketchStudio({ page }: { page: Page }) {
  await createTee({ page, tool: null })
  return openSketchStep({ page })
}

/** The open design's Edit sketch step, with the editor in it. */
export async function openSketchStep({ page }: { page: Page }) {
  await openEntry({ page, id: 'sketch' })
  const step = page.locator('[data-step-slot="sketch"]')
  await expect(step.getByTestId('sketch-editor')).toHaveAttribute('data-layout', 'panel', { timeout: 30_000 })
  return step
}
