import { expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectSaved, newEmail, panelCanvas, signIn } from './helpers'

/**
 * What a screen reader hears in the studio (workstream K, 6 Dec): the 3D
 * stage is named for the garment, its colour and the side in view, and
 * described by what is on it; each flat side's canvas lists its own items;
 * a drag says where the item landed; saving is a polite status.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test.use({ viewport: { width: 1366, height: 768 } })

test('the 3D stage and the flat sides say what they show, and a drag says where it landed', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'reader' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  // Saving is said politely, without moving focus.
  await expect(page.locator('[data-save-indicator]')).toHaveAttribute('aria-live', 'polite')

  const scene = page.getByRole('img', { name: /^3D preview: / })
  await expect(scene).toHaveAccessibleName(/^3D preview: [a-z -]+ tee, seen from three-quarters$/)
  await expect(scene).toHaveAccessibleDescription('3D preview of your design. No artwork on it yet.')
  await expect(panelCanvas({ page, panel: 'Front' })).toHaveAccessibleDescription('Nothing on the front yet.')

  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill('HELLO')
  await page.getByPlaceholder('Your text').press('Enter')
  await expectSaved({ page })
  await expect(scene).toHaveAccessibleDescription('3D preview of your design. Front: “HELLO”.')
  await expect(panelCanvas({ page, panel: 'Front' })).toHaveAccessibleDescription('On the front: “HELLO”.')

  // Turning the camera changes the name.
  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Back', exact: true }).click()
  await expect(scene).toHaveAccessibleName(/, seen from the back$/)
  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front', exact: true }).click()

  // A pointer drag of the word: the readout beside the pointer is hidden, so the end is said aloud.
  for (const [name, value] of [['Position X, percent of panel', '50'], ['Position Y, percent of panel', '50']] as const) {
    await page.getByRole('textbox', { name }).fill(value)
    await page.getByRole('textbox', { name }).press('Enter')
  }
  const box = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 6 })
  await page.mouse.up()
  const x = await page.getByRole('textbox', { name: 'Position X, percent of panel' }).inputValue()
  expect(Number(x)).toBeGreaterThan(50)
  await expect(page.getByRole('status').filter({ hasText: new RegExp(`^HELLO: position X ${x}%, Y \\d+%\\.$`) })).toBeAttached()
})
