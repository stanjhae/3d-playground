import { type Page, expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Version history in the studio (2 Dec): each version with a small picture
 * drawn from its own saved document and how long ago it was saved; any
 * version can be named; a restore is one undo step.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** The saved head's text, read the way the app reads it. */
function headText({ page, designId }: { page: Page; designId: string }) {
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return JSON.stringify((await response.json()).head.content)
  }, designId)
}

test('versions show a picture and a time, can be named, and a restore can be undone', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'history-names' })
  emails.push(email)
  await page.setViewportSize({ width: 1366, height: 768 })
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!

  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill('MAISON')
  await page.getByPlaceholder('Your text').press('Enter')
  await expectSaved({ page })

  const history = page.getByRole('complementary', { name: 'Version history' })
  await history.getByRole('button', { name: 'Show', exact: true }).click()
  const first = history.locator('li[data-version="1"]')
  await expect(first).toBeVisible()

  // Drawn from the stored document, no server render needed.
  await expect(first.locator('[data-version-thumbnail]')).toHaveAttribute('data-version-thumbnail', 'still', { timeout: 20_000 })
  await expect(first.locator('time')).toHaveText(/Just now|min ago/)

  // Name the first version; the name stays after the panel reloads.
  await first.getByRole('button', { name: 'Name v1' }).click()
  await first.getByLabel('Name for v1').fill('Before the big print')
  await first.getByRole('button', { name: 'Save name' }).click()
  await expect(first).toContainText('v1 · Before the big print')
  await history.getByRole('button', { name: 'Hide' }).click()
  await history.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(history.locator('li[data-version="1"]')).toContainText('Before the big print')
  await expect(history.getByRole('button', { name: 'Rename v1' })).toBeVisible()

  // Restore the blank first version, then undo the restore.
  await history.locator('li[data-version="1"]').getByRole('button', { name: 'Restore' }).click()
  await history.getByRole('dialog', { name: 'Restore version 1' }).getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(history.getByText(/Undo brings back what you had/)).toBeVisible()
  await expectSaved({ page })
  expect(await headText({ page, designId })).not.toContain('MAISON')

  // Undo brings the word back, and autosave keeps it as a new version.
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click()
  await expect.poll(() => headText({ page, designId }), { timeout: 20_000 }).toContain('MAISON')
  await expectSaved({ page })
})

test('two versions, or a version and the draft, compare side by side without touching the draft', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'history-compare' })
  emails.push(email)
  await page.setViewportSize({ width: 1366, height: 1200 })
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill('MAISON')
  await page.getByPlaceholder('Your text').press('Enter')
  await expectSaved({ page })

  const history = page.getByRole('complementary', { name: 'Version history' })
  await history.getByRole('button', { name: 'Show', exact: true }).click()
  const head = Number(await history.locator('li[data-version]').first().getAttribute('data-version'))
  expect(head).toBeGreaterThan(1)

  // Two saved versions: both stills, and what changed in words.
  await history.getByRole('button', { name: 'Compare v1' }).click()
  await expect(history.getByText('Comparing v1: pick another version, or the current draft.')).toBeVisible()
  await history.getByRole('button', { name: `Compare v${head}` }).click()
  const compare = history.getByTestId('version-compare')
  await expect(compare).toContainText('Front: added text “MAISON”')
  await expect(compare.locator('[data-version-thumbnail="still"]')).toHaveCount(2, { timeout: 20_000 })
  await expect(history.getByRole('button', { name: 'Compare v1' })).toHaveAttribute('aria-pressed', 'true')

  // A version against the draft; the draft stays saved and unchanged.
  await compare.getByRole('button', { name: 'Close' }).click()
  await history.getByRole('button', { name: `Compare v${head}` }).click()
  await history.getByRole('button', { name: 'Current draft' }).click()
  await expect(compare).toContainText(`No differences between v${head} → Current draft.`)
  await expectSaved({ page })
  await expect(history.locator('li[data-version]').first()).toHaveAttribute('data-version', String(head))
})
