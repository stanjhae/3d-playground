import { expect, test } from '@playwright/test'

import { HOUSE_COPY } from '../src/lib/house-copy'
import { chooseTool, deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/** Letter spacing and an outline on a word (1 Dec), saved with the design. */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('a word takes letter spacing and an outline, and both come back after a reload', async ({ page }) => {
  const email = newEmail({ label: 'text-style' })
  emails.push(email)
  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill('SPACE')
  await page.getByPlaceholder('Your text').press('Enter')

  const spacing = page.getByRole('slider', { name: 'Letter spacing of SPACE' })
  await spacing.focus()
  for (let step = 0; step < 10; step += 1) {
    await page.keyboard.press('ArrowRight')
  }
  await spacing.blur()

  const outline = page.getByRole('switch', { name: 'Outline on SPACE' })
  await outline.click()
  await expect(outline).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('group', { name: 'Outline colour of SPACE' }).getByRole('button', { name: 'Outline Oxblood' }).click()
  // Saved: the stored design has both (a "Saved" from an earlier change isn't enough).
  await expect
    .poll(async () => {
      const designId = new URL(page.url()).searchParams.get('cloud')!
      return page.evaluate(async (id) => {
        const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
        const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
        const word = (await response.json()).head.content.panels.front.layers.find((layer: { kind: string }) => layer.kind === 'text')
        return { tracking: word?.tracking, outline: word?.outline?.color }
      }, designId)
    }, { timeout: 30_000 })
    .toEqual({ tracking: 0.1, outline: '#6b1d2a' })

  await page.reload()
  await page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth }).getByRole('button', { name: 'SPACE', exact: true }).click()
  await expect(page.getByRole('slider', { name: 'Letter spacing of SPACE' })).toHaveValue('0.1')
  await expect(page.getByRole('switch', { name: 'Outline on SPACE' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('button', { name: 'Outline Oxblood' })).toHaveAttribute('aria-pressed', 'true')
})
