import { type Page, expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Pattern import (2D-to-3D Phase C): in Pattern build, import a skirt from
 * a Seamly2D-style AAMA DXF in inches, confirm each piece's role and the
 * suggested seams, and see it drape and save. The drape's time is attached
 * as an annotation.
 */

// Behind a flag: these run only against a build with
// `VITE_FLP_PATTERN_IMPORT=true` (and Pattern build), which the `all` flag
// profile (the default, playwright.config.ts) sets.
test.skip(
  (process.env.VITE_FLP_PATTERN_IMPORT !== 'true' || process.env.VITE_FLP_PATTERN_BUILD !== 'true') && (process.env.E2E_FLAGS ?? 'all') !== 'all',
  'Pattern import is off: set VITE_FLP_PATTERN_IMPORT=true and VITE_FLP_PATTERN_BUILD=true, or E2E_FLAGS=all',
)

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type SavedPattern = {
  pieces: Array<{ id: string; label: string; place: { anchor: string }; outline?: Array<{ x: number; y: number }> }>
  seams: Array<{ id: string; kind: string; a: { piece: string }; b: { piece: string } }>
}

async function savedPattern({ page }: { page: Page }): Promise<SavedPattern> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head?.content?.pattern ?? null
  }, designId)
}

const drapeState = (page: Page) => page.getByTestId('pattern-drape-state')

test('import a DXF, confirm roles and seams, and drape it', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'pattern-import' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })
  await page.getByRole('switch', { name: 'Pattern', exact: true }).click()
  const editor = page.getByTestId('pattern-editor')
  await expect(editor).toBeVisible({ timeout: 30_000 })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })

  // 1. The file: its two pieces, named, in centimetres from inches, each with a suggested role.
  const build = page.getByTestId('pattern-build')
  await build.getByRole('button', { name: 'Import pattern' }).click()
  const panel = page.getByTestId('pattern-import')
  await panel.locator('input[type="file"]').setInputFiles('src/lib/pattern-import/fixtures/seamly2d-skirt.dxf')
  const roles = page.getByTestId('pattern-import-roles')
  await expect(roles).toContainText('2 pieces')
  await expect(roles.locator('[data-import-piece="skirtFront"]')).toContainText('56.0 cm × 60.0 cm')
  await expect(roles.getByRole('combobox', { name: 'What Skirt front is' })).toHaveValue('lower-front')
  await expect(roles.getByRole('combobox', { name: 'What Skirt back is' })).toHaveValue('lower-back')

  // 2. The seams: both side seams suggested and kept, named by what they are.
  await roles.getByRole('button', { name: 'Next: seams' }).click()
  const seams = page.getByTestId('pattern-import-seams')
  await expect(seams.getByRole('checkbox')).toHaveCount(2)
  await expect(seams.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await expect(seams).toContainText('Skirt front (left side seam) to Skirt back (right side seam)')
  await expect(seams).toContainText('Skirt front (right side seam) to Skirt back (left side seam)')

  // 3. Use it: the pieces replace the tee's, drape and save.
  const runsBefore = Number(await drapeState(page).getAttribute('data-runs'))
  const started = Date.now()
  await seams.getByRole('button', { name: 'Use this pattern' }).click()
  await expect(panel).toHaveCount(0)
  await expect(editor.locator('[data-piece="skirtFront"]')).toBeVisible()
  await expect(editor.locator('[data-piece="front"]')).toHaveCount(0)
  await expect(drapeState(page)).not.toHaveAttribute('data-runs', String(runsBefore), { timeout: 30_000 })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
  test.info().annotations.push({ type: 'drape-ms', description: String(Date.now() - started) })

  if (process.env.PATTERN_IMPORT_SHOTS) {
    await page.screenshot({ path: `${process.env.PATTERN_IMPORT_SHOTS}/imported-skirt.png`, scale: 'css' })
  }

  await expectSaved({ page })
  const saved = await savedPattern({ page })
  expect(saved.pieces.map((piece) => piece.label)).toEqual(['Skirt front', 'Skirt back'])
  expect(saved.pieces.map((piece) => piece.place.anchor)).toEqual(['hip-front', 'hip-back'])
  expect(saved.seams).toHaveLength(2)
  expect(saved.seams.every((seam) => seam.kind === 'sew' && seam.a.piece === 'skirtFront' && seam.b.piece === 'skirtBack')).toBe(true)

  // Undo brings the tee back in one step.
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor.locator('[data-piece="front"]')).toBeVisible()
})
