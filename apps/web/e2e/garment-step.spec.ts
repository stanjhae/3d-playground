import { type Page, expect, test } from '@playwright/test'

import { openPatternPieces, saveDraft, tapTile } from './garment-step'
import { chooseTool, cloudDesignCount, createTee, deleteAccounts, expectSaved, newEmail, signIn } from './helpers'
import { expectPrintedPocket } from './printed-2d'

/**
 * The client review of 17 Dec, at desktop size: the Garment step is the
 * garment and its Cut sliders, a tile starts a design with nothing saved,
 * and Sewing pattern & pockets holds the pockets and the pattern pieces.
 * `touch.spec.ts` has the phone's half.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const savedTrims = ({ page }: { page: Page }) =>
  page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return ((await response.json()).head?.content?.pattern?.trims ?? null) as { pockets?: unknown[]; buttons?: unknown[] } | null
  }, new URL(page.url()).searchParams.get('cloud')!)

test('a tile opens the studio with nothing saved until a real change, and My Studio has one way to it', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'tile-start' })
  emails.push(email)
  await signIn({ page, email })

  // My Studio: one Create a design, and none of the old ways beside it.
  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: 'Create a design' })).toHaveCount(1)
  await expect(main.getByRole('button', { name: /^(Create an? |Start from an example|Draw a garment)/ })).toHaveCount(0)
  await expect(main.getByRole('combobox', { name: 'Garment', exact: true })).toHaveCount(0)

  await tapTile({ page, garment: 'hoodie' })
  await expect(page).not.toHaveURL(/cloud=/)
  expect(await cloudDesignCount({ page })).toBe(0)

  // On a laptop a draft keeps the category gallery: looking round it, and picking from it, saves nothing.
  const gallery = page.getByRole('navigation', { name: 'Garment gallery' })
  await expect(gallery).toBeVisible()
  await expect(page.getByRole('button', { name: 'Change garment' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Dresses', exact: true }).click()
  await gallery.getByRole('button', { name: /^Gown/ }).click()
  await expect(page.getByRole('img', { name: /^3D preview: / })).toHaveAccessibleName(/ gown, /)
  expect(await cloudDesignCount({ page })).toBe(0)

  await saveDraft({ page })
  expect(await cloudDesignCount({ page })).toBe(1)
})

test('the landing’s Start creating leads everyone to the garment tiles; a guest’s one design is offered back and never replaced unasked', async ({ page }) => {
  test.setTimeout(180_000)
  const start = page.getByRole('main').getByRole('link', { name: 'Start creating' }).first()
  const preview = page.getByRole('img', { name: /^3D preview: / })

  // Signed out: the tiles, with no sign-in asked (beta audit, 22 Dec: it was a tee, in Draw).
  await page.goto('/')
  await start.click()
  await expect(page).toHaveURL(/\/studio\?new=true/)
  await expect(page.getByRole('heading', { name: 'Pick a garment' })).toBeVisible()
  await expect(page.locator('[data-guest-draft]')).toHaveCount(0)

  // A tile opens the studio on that garment, on Garment, the first step.
  await page.locator('[data-garment-tile="hoodie"]').click()
  await expect(page).toHaveURL(/\/create\?step=select/)
  await expect(preview).toHaveAccessibleName(/hoodie/i, { timeout: 30_000 })

  // A reload opens the same garment: the device's draft, not a tee.
  await page.reload()
  await expect(preview).toHaveAccessibleName(/hoodie/i, { timeout: 30_000 })

  // With work on it, the tiles offer it back, and ask before another garment replaces it.
  await page.getByRole('radiogroup', { name: 'Tools' }).getByRole('radio', { name: 'Text', exact: true }).click()
  await page.getByPlaceholder('Your text').fill('MINE')
  await expect(preview).toHaveAccessibleDescription(/“MINE”/)
  await page.waitForTimeout(1_800)
  await page.goto('/')
  await start.click()
  const kept = page.locator('[data-guest-draft]')
  await expect(kept).toContainText('You have a design saved on this device.')
  await page.locator('[data-garment-tile="tee"]').click()
  const ask = page.getByRole('dialog', { name: 'Start a new design?' })
  await expect(ask).toBeVisible()
  await ask.getByRole('button', { name: 'Keep my design' }).click()
  await expect(page).toHaveURL(/\/studio\?new=true/)
  await kept.getByRole('link', { name: 'Continue your design' }).click()
  await expect(page).toHaveURL(/\/create\?step=design/)
  await expect(preview).toHaveAccessibleName(/hoodie/i, { timeout: 30_000 })
  await expect(preview).toHaveAccessibleDescription(/“MINE”/)

  // The rest of My Studio still needs the account.
  await page.goto('/studio')
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/)
})

test('signed in, Start creating leads to the garment tiles, and a tile opens a draft with nothing saved', async ({ page }) => {
  test.setTimeout(120_000)
  const start = page.getByRole('main').getByRole('link', { name: 'Start creating' }).first()
  const email = newEmail({ label: 'landing-start' })
  emails.push(email)
  await signIn({ page, email })
  await page.goto('/')
  await start.click()
  await expect(page).toHaveURL(/\/studio\?new=true/)
  await page.locator('[data-garment-tile="hoodie"]').click()
  await expect(page).toHaveURL(/\/create\?.*garment=hoodie/)
  await expect(page.getByRole('img', { name: /^3D preview: / })).toHaveAccessibleName(/hoodie/i, { timeout: 30_000 })
  expect(await cloudDesignCount({ page })).toBe(0)
})

test('pockets and buttons go on a Pattern-mode design from Sewing pattern & pockets, and the pieces open and close', async ({ page }) => {
  test.skip(process.env.VITE_FLP_TRIMS !== 'true', 'Trims are off')
  test.setTimeout(240_000)
  const email = newEmail({ label: 'sewing-step' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: 'Sewing pattern & pockets' })

  // Real 3D, then Printed 2D, then the pieces, closed.
  const pieces = page.getByTestId('edit-pattern-pieces')
  const open = pieces.getByRole('button', { name: 'Edit pattern pieces' })
  const editor = page.getByTestId('pattern-editor')
  await expect(page.getByRole('heading', { name: 'Real 3D' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Printed 2D' })).toBeVisible()
  await expect(page.locator('[data-trim-group="real-3d"] ~ [data-trim-group="printed-2d"] ~ [data-testid="edit-pattern-pieces"]')).toBeVisible()
  await expect(open).toHaveAttribute('aria-expanded', 'false')
  await expect(editor).toHaveCount(0)

  await openPatternPieces({ page })
  // Held back on beta: no strain map unless the build has it.
  await expect(page.getByTestId('strain-map-controls')).toHaveCount(process.env.VITE_FLP_STRAIN_MAP === 'true' ? 1 : 0)
  await page.getByTestId('pattern-done').click()
  await expect(editor).toHaveCount(0)
  await expect(open).toBeFocused()

  // Still in Pattern mode, its pieces closed: a pocket and a button go on from here, and are saved.
  const trims = page.getByTestId('pattern-trims-panel')
  await trims.getByRole('button', { name: 'Add pocket' }).click()
  const pocket = trims.locator('[data-pattern-trim="pocket1"]')
  await expect(pocket).toBeFocused()
  await expect(pocket).toHaveAttribute('aria-pressed', 'true')
  await trims.getByRole('button', { name: 'Add button' }).click()
  await expect(trims.locator('[data-pattern-trim]')).toHaveCount(2)
  await expect(page.getByTestId('pattern-trims-state')).toHaveAttribute('data-pockets', '1', { timeout: 60_000 })
  await expect(page.getByTestId('pattern-trims-issues')).toHaveCount(0)
  await expectSaved({ page })
  await expect.poll(async () => (await savedTrims({ page }))?.pockets?.length, { timeout: 30_000 }).toBe(1)
  expect((await savedTrims({ page }))?.buttons).toHaveLength(1)

  // Back from another step, the pieces are closed again and the trims are still there.
  await chooseTool({ page, tool: 'Text' })
  await chooseTool({ page, tool: 'Sewing pattern & pockets' })
  await expect(open).toHaveAttribute('aria-expanded', 'false')
  await expect(trims.locator('[data-pattern-trim]')).toHaveCount(2)
})

test('a printed pocket from Printed 2D shows on the garment, and one undo takes it off', async ({ page }) => {
  test.skip(process.env.VITE_FLP_TRIMS !== 'true', 'Trims are off')
  test.setTimeout(150_000)
  const email = newEmail({ label: 'printed-pocket' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: 'Sewing pattern & pockets' })
  await expectSaved({ page })
  await expectPrintedPocket({ page, press: 'click' })
})

test('a pocket as a draft’s first change makes the design, and is still there after a reload', async ({ page }) => {
  test.skip(process.env.VITE_FLP_TRIMS !== 'true', 'Trims are off')
  test.setTimeout(150_000)
  const email = newEmail({ label: 'pocket-first' })
  emails.push(email)
  await signIn({ page, email })
  await tapTile({ page, garment: 'tee' })
  await chooseTool({ page, tool: 'Sewing pattern & pockets' })
  await expect(page.getByTestId('garment-trims-state')).toHaveText('No trims yet.')
  expect(await cloudDesignCount({ page })).toBe(0)

  const trims = page.getByTestId('garment-trims')
  await trims.getByRole('button', { name: 'Add pocket' }).click()
  await expect(trims.getByRole('button', { name: 'Click where it goes…' })).toHaveAttribute('aria-pressed', 'true')
  // The layer over the front that takes the click, measured now that it waits for one: a draft's layout can still be settling.
  const front = page.locator('[data-trims-layer="front"]')
  const box = (await front.boundingBox())!
  await front.click({ position: { x: box.width * 0.65, y: box.height * 0.35 } })
  const pocket = page.locator('[data-garment-trim="pocket-1"]').first()
  await expect(pocket).toBeVisible()

  await expect(page).toHaveURL(/\/create\?.*cloud=[0-9a-f-]+/, { timeout: 30_000 })
  await expectSaved({ page })
  expect(await cloudDesignCount({ page })).toBe(1)
  await page.reload()
  await chooseTool({ page, tool: 'Sewing pattern & pockets' })
  await expect(pocket).toBeVisible({ timeout: 30_000 })
  expect(await cloudDesignCount({ page })).toBe(1)
})
