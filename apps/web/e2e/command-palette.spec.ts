import { expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * The command palette (⌘K, 1 Dec): every studio action by name. It opens
 * from the keys or the header, a search runs the best match on Enter, what
 * the selected item takes is offered only while there is one, and Esc
 * closes it with focus back where it was.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('a search runs a command, and the selected word’s commands come and go with it', async ({ page }) => {
  const email = newEmail({ label: 'palette' })
  emails.push(email)
  await page.setViewportSize({ width: 1366, height: 768 })
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  const palette = page.getByRole('dialog', { name: 'Commands' })
  const search = palette.getByRole('combobox', { name: 'Search commands' })
  const options = palette.getByRole('option')

  // From the header, for anyone who doesn't know the key; Esc puts focus back.
  const opener = page.getByRole('button', { name: 'Search commands' })
  await opener.click()
  await expect(search).toBeFocused()
  // Nothing selected: nothing to remove.
  await expect(palette.getByRole('option', { name: /^Remove / })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(palette).toHaveCount(0)
  await expect(opener).toBeFocused()

  // A search opens a tool by name.
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('type')
  await expect(options.first()).toHaveAccessibleName(/^Text/)
  await page.keyboard.press('Enter')
  await expect(palette).toHaveCount(0)
  await expect(page.getByPlaceholder('Your text')).toBeVisible()

  await page.getByPlaceholder('Your text').fill('MAISON')
  await page.getByPlaceholder('Your text').press('Enter')
  await expect(page.getByRole('toolbar', { name: 'MAISON actions' })).toBeVisible()

  // ⌘K works from inside a text field too; the selected word's commands lead.
  await page.getByPlaceholder('Your text').focus()
  await page.keyboard.press('ControlOrMeta+k')
  await expect(options.first()).toHaveAccessibleName(/^Remove MAISON/)
  await search.fill('flip up')
  await expect(options).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Upside down' })).toHaveAttribute('aria-pressed', 'true')
  // Focus went back to the type field, and the word is still selected.
  await expect(page.getByPlaceholder('Your text')).toBeFocused()

  // Arrow keys move through the list; nothing found says so.
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('bring')
  await page.keyboard.press('ArrowDown')
  await expect(palette.getByRole('option', { selected: true })).toHaveAccessibleName(/^Bring MAISON to the front/)
  await search.fill('zzz')
  await expect(palette.getByText('Nothing matches “zzz”.')).toBeVisible()

  // Remove it from the palette: its commands are gone next time.
  await search.fill('delete')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('toolbar', { name: 'MAISON actions' })).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette.getByRole('option', { name: /MAISON/ })).toHaveCount(0)
  await expect(palette.getByRole('option', { name: /^Undo/ })).toBeVisible()
})
