import { expect, type Page, test } from '@playwright/test'

import { expectWcag } from './a11y'
import { createTee, deleteAccounts, expectSaved, newEmail, openPanel, signIn } from './helpers'

/**
 * The studio's colour palette (K1): base colours, tints and shades, standard
 * brights, recents and "More colours", the same control wherever a colour is
 * chosen. Runs on a desktop, a touch phone and an iPad.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** A new tee with Colour & fabric open on its Colour tab. */
async function openClothColour({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expectSaved({ page })
  await openPanel({ page, name: 'Colour & fabric' })
  return cloth({ page })
}

function cloth({ page }: { page: Page }) {
  return page.locator('[data-colour-choice]').filter({ visible: true }).first()
}

/** The cloth colour the server holds. */
async function savedCloth({ page }: { page: Page }) {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token as string
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const design = (await response.json()) as { head?: { content?: { base?: { color?: string } } } }
    return design.head?.content?.base?.color ?? null
  }, designId)
}

test('a tint and a typed hex colour the cloth, and both stay as recents after a reload', async ({ page }) => {
  test.setTimeout(180_000)
  const palette = await openClothColour({ page, label: 'palette' })
  const toggle = palette.getByRole('button', { name: 'Tints & shades' })

  // Compact first: base and standard rows, the columns one tap away.
  await expect(palette.getByRole('button', { name: 'Navy', exact: true })).toBeVisible()
  await expect(palette.getByRole('button', { name: 'Sky blue', exact: true })).toBeAttached()
  await expect(palette.getByRole('button', { name: 'Light teal', exact: true })).toHaveCount(0)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')

  const teal = palette.getByRole('button', { name: 'Light teal', exact: true })
  await teal.click()
  await expect(teal).toHaveAttribute('aria-pressed', 'true')
  await expect(teal.locator('svg')).toBeVisible()
  await expect.poll(() => savedCloth({ page }), { timeout: 30_000 }).toBe('#7ec4c4')
  // On the garment too: the 3D view's name follows the cloth.
  await expect(page.getByRole('img', { name: /^3D preview: (light )?teal tee/ })).toBeAttached()

  // Every swatch is a finger wide, and the page itself never scrolls sideways.
  const box = (await teal.boundingBox())!
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)

  // Any colour: typed, in the studio's own picker and never the browser's.
  await palette.getByRole('button', { name: /more colours$/ }).click()
  await expect(page.locator('input[type="color"]')).toHaveCount(0)
  // The whole picker opens in view, down to the hex field.
  await expect(palette.getByRole('textbox', { name: /: hex$/ })).toBeInViewport({ ratio: 1 })
  const hex = palette.getByRole('textbox', { name: /: hex$/ })
  await hex.fill('nope')
  await hex.press('Enter')
  await expect(palette.getByRole('alert')).toHaveText('Enter a hex colour, like #c4a15a.')
  await hex.fill('2A7F62')
  await hex.press('Enter')
  await expect(hex).toHaveValue('#2a7f62')
  await expect.poll(() => savedCloth({ page }), { timeout: 30_000 }).toBe('#2a7f62')
  await palette.getByRole('button', { name: 'Back to colours' }).click()
  await expect(palette.getByRole('button', { name: /more colours$/ })).toBeFocused()

  const recents = palette.getByRole('rowgroup', { name: 'Recent colours' }).getByRole('button')
  await expect(recents).toHaveCount(2)
  await expect(recents.first()).toHaveAccessibleName('Green, recent')
  await expect(recents.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(recents.nth(1)).toHaveAccessibleName('Light teal, recent')

  await expectSaved({ page })
  await page.reload()
  await expect(recents).toHaveCount(2, { timeout: 30_000 })
  await expect(recents.first()).toHaveAccessibleName('Green, recent')
  // So does the choice to see the columns.
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
})

test('a drag in the custom picker is one change and one recent', async ({ page }) => {
  test.setTimeout(150_000)
  const palette = await openClothColour({ page, label: 'palette-drag' })
  await palette.getByRole('button', { name: /more colours$/ }).click()
  const area = palette.getByRole('slider', { name: /saturation and brightness$/ })
  const hex = palette.getByRole('textbox', { name: /: hex$/ })
  const before = await hex.inputValue()
  await area.scrollIntoViewIfNeeded()
  const box = (await area.boundingBox())!
  await page.mouse.move(box.x + 12, box.y + 12)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.3, { steps: 6 })
  await expect(hex).not.toHaveValue(before)
  await page.mouse.up()
  const first = await hex.inputValue()
  await expect.poll(() => savedCloth({ page }), { timeout: 30_000 }).toBe(first)

  // The hue, by keyboard.
  const hue = palette.getByRole('slider', { name: /: hue$/ })
  await hue.focus()
  await hue.press('End')
  await expect(hue).toHaveValue('359')
  await hue.press('Home')
  await expect(hue).toHaveValue('0')

  // Esc goes back to the palette.
  await page.keyboard.press('Escape')
  await expect(palette.getByRole('rowgroup', { name: 'Recent colours' }).getByRole('button', { name: /, recent/ })).toHaveCount(1)
})

test('the arrow keys walk the palette, which is one tab stop', async ({ page }) => {
  test.setTimeout(150_000)
  const palette = await openClothColour({ page, label: 'palette-keys' })
  const grid = palette.getByRole('grid')
  await expect(grid.locator('button[tabindex="0"]')).toHaveCount(1)
  const swatch = (name: string) => grid.getByRole('button', { name, exact: true })

  await swatch('White').focus()
  await page.keyboard.press('ArrowRight')
  await expect(swatch('Ink')).toBeFocused()
  await page.keyboard.press('End')
  await expect(swatch('Navy')).toBeFocused()
  // Scrolled into view, not focused out of sight.
  await expect(swatch('Navy')).toBeInViewport({ ratio: 0.9 })
  await page.keyboard.press('ArrowDown')
  await expect(swatch('Hot pink')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(swatch('Purple')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(swatch('Purple')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => savedCloth({ page }), { timeout: 30_000 }).toBe('#7b2fbe')

  // Out in one Tab, and back on the colour in use.
  await page.keyboard.press('Tab')
  await expect(palette.getByRole('button', { name: 'Tints & shades' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(swatch('Purple')).toBeFocused()
})

test('the palette and the custom picker pass WCAG in light and dark', async ({ page }) => {
  test.setTimeout(180_000)
  const palette = await openClothColour({ page, label: 'palette-axe' })
  await palette.getByRole('button', { name: 'Tints & shades' }).click()
  await palette.getByRole('button', { name: 'Dark blue', exact: true }).click()

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    // The theme really changed. On the dark theme the swatches sit on a white tray so
    // colours read true; on the light theme the panel is already light, so no box.
    const ground = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-flv-paper').trim())
    expect(ground).toBe(colorScheme === 'dark' ? '#111318' : '#fcfcfd')
    await expect(palette.getByRole('grid')).toHaveCSS('background-color', colorScheme === 'dark' ? 'rgb(255, 255, 255)' : 'rgba(0, 0, 0, 0)')
    await expectWcag({ page, name: `palette, ${colorScheme}` })
    await palette.getByRole('button', { name: /more colours$/ }).click()
    await expectWcag({ page, name: `custom picker, ${colorScheme}` })
    await palette.getByRole('button', { name: 'Back to colours' }).click()
  }
})
