import { type Page, expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Pocket flaps: in the Pattern editor, give a pocket on the tee a flap and
 * a button through it, see it dressed on the 3D drape (its cloth draped
 * over the pocket by cloth-to-cloth collision), and find it saved. As in
 * pattern-trims.spec.ts, the 3D check reads the counts `PatternTrims`
 * reports from the meshes it built.
 */

test.skip(process.env.VITE_FLP_TRIMS !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all', 'Trims are off: set VITE_FLP_TRIMS=true or E2E_FLAGS=all')

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function savedPocket({ page }: { page: Page }) {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head?.content?.pattern?.trims?.pockets?.[0] ?? null
  }, designId)
}

const drapeState = (page: Page) => page.getByTestId('pattern-drape-state')

test('give a pocket a buttoned flap and see it draped over the pocket in 3D', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'flaps' })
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

  const state = page.getByTestId('pattern-trims-state')
  await page.getByTestId('pattern-trims').getByRole('button', { name: 'Add pocket' }).click()
  await expect(editor.locator('[data-trim="pocket1"]')).toBeFocused()
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expect(state).toHaveAttribute('data-pockets', '1', { timeout: 30_000 })

  // The pocket's open at the top by default, so it can take a flap.
  const tools = page.getByTestId('pattern-flap-tools')
  await tools.getByRole('switch', { name: 'Flap over the opening' }).check()
  await expect(editor.locator('[data-trim-flap="pocket1"]')).toBeVisible()
  await expect(editor.locator('[data-trim="pocket1"]')).toHaveAttribute('aria-label', /with a 5\.0 cm flap\./)
  await tools.getByRole('checkbox', { name: 'Button it down' }).check()
  await expect(editor.locator('[data-trim="pocket1"]')).toHaveAttribute('aria-label', /with a 5\.0 cm flap and a button\./)

  // Draped: the flap's cloth is in the drape, with its seam and button.
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expect(state).toHaveAttribute('data-flaps', '1', { timeout: 30_000 })
  await expect(state).toHaveText('In 3D: 1 pocket, 1 flap, 1 button.')
  await expectSaved({ page })
  await test.info().attach('pocket with a buttoned flap', { body: await page.screenshot({ path: test.info().outputPath('pocket-flap.png') }), contentType: 'image/png' })

  expect(await savedPocket({ page })).toMatchObject({ id: 'pocket1', sewn: ['right', 'bottom', 'left'], flap: { h: 50, button: true } })

  // Sewing the pocket's top shut (opening its left side instead: a pocket keeps one edge open)
  // takes the flap off, and the switch says why it's off.
  const trimTools = page.getByTestId('pattern-trim-tools')
  await trimTools.getByRole('checkbox', { name: 'Left side' }).uncheck()
  await trimTools.getByRole('checkbox', { name: 'Top' }).check()
  await expect(tools.getByRole('switch', { name: 'Flap over the opening' })).toBeDisabled()
  await expect(tools).toContainText('A flap goes over an open top')
  await expect(editor.locator('[data-trim-flap="pocket1"]')).toHaveCount(0)
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expect(state).toHaveAttribute('data-flaps', '0', { timeout: 30_000 })
})
