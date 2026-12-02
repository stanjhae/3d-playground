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

test('the design itself from the palette: rename in place, duplicate, shortcuts and back to My Studio', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'palette-design' })
  emails.push(email)
  await page.setViewportSize({ width: 1366, height: 768 })
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  const palette = page.getByRole('dialog', { name: 'Commands' })
  const search = palette.getByRole('combobox', { name: 'Search commands' })

  // Rename: the palette asks for the name itself; Esc goes back to the commands first.
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('rename')
  await page.keyboard.press('Enter')
  const name = palette.getByRole('textbox', { name: 'Design name' })
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('Untitled tee')
  await page.keyboard.press('Escape')
  await expect(search).toBeFocused()
  await search.fill('rename')
  await page.keyboard.press('Enter')
  await name.fill('Night market')
  await page.keyboard.press('Enter')
  await expect(palette).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Design name' })).toHaveValue('Night market')
  const original = new URL(page.url()).searchParams.get('cloud')

  // ? shows the shortcuts sheet, listing the palette's own key; so does the palette.
  await page.locator('body').press('?')
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText('Search every command by name')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('shortcuts')
  await expect(palette.getByRole('option').first()).toHaveAccessibleName(/^Show keyboard shortcuts/)
  await page.keyboard.press('Enter')
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')

  // Duplicate: a copy opens in its place, and the original is untouched.
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('duplicate this')
  await page.keyboard.press('Enter')
  await expect(page).not.toHaveURL(new RegExp(`cloud=${original}`))
  await expect(page.getByRole('textbox', { name: 'Design name' })).toHaveValue('Night market copy')
  await expectSaved({ page })

  // And back to the library, where both are.
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('my studio')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Your designs', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Night market', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Night market copy' })).toBeVisible()
})
