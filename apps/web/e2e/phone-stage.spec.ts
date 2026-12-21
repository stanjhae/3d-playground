import { expect, type Page, test } from '@playwright/test'

import { startDesign } from './helpers'

/**
 * The studio's stage and tool drawer (client review, 21 Dec), as a guest so
 * no account is made: on a phone, Flat / 3D and the camera views share one
 * short row on the stage; the tools are a drawer with three stops whose
 * handle is a 48 px target that also answers a tap and the keyboard; the
 * tools keep a gutter each side for a thumb to scroll in; and the actions
 * for what is picked ride beside it on the garment. On a wide screen none of
 * the phone's chrome shows. Runs on `chromium`, `chromium-touch` and `ipad`.
 */

const PHONE_WIDTH = 768

function phone(page: Page) {
  return page.viewportSize()!.width < PHONE_WIDTH
}

async function openStudio({ page }: { page: Page }) {
  await startDesign({ page, garment: 'tee' })
  await page.getByRole('navigation', { name: 'Studio' }).first().waitFor()
  // The Graphics entry (a design tool): the drawer, the stage row and the riding bar are all about it.
  const graphics = page.getByRole('navigation', { name: 'Studio' }).getByRole('radio', { name: 'Graphics', exact: true })
  await graphics.click()
  await expect(graphics).toHaveAttribute('aria-checked', 'true')
}

test('a phone puts Flat / 3D and the camera views in one short row on the stage', async ({ page }) => {
  test.skip(!phone(page), 'A phone layout')
  await openStudio({ page })

  const row = page.locator('[data-stage-row]')
  await expect(row).toBeVisible()
  await expect(row.getByRole('radiogroup', { name: 'View', exact: true })).toBeVisible()
  await expect(row.getByRole('radiogroup', { name: 'Camera' })).toBeVisible()
  // The full names stay the accessible ones.
  await expect(row.getByRole('radio', { name: 'Flat view' })).toBeVisible()
  await expect(row.getByRole('radio', { name: '3D view' })).toBeVisible()
  const box = (await row.boundingBox())!
  // One row, under 48 px, and nothing scrolled out of sight at this width.
  expect(box.height).toBeLessThan(48)
  expect(await row.getByRole('radiogroup', { name: 'Camera' }).evaluate((bar) => bar.scrollWidth - bar.clientWidth)).toBeLessThanOrEqual(0)
  // Each view is still a target of at least 24 px (WCAG 2.5.8).
  for (const radio of await row.getByRole('radio').all()) {
    const size = (await radio.boundingBox())!
    expect(Math.round(size.width)).toBeGreaterThanOrEqual(24)
    expect(Math.round(size.height)).toBeGreaterThanOrEqual(24)
  }
  // The row heading the tool sheet is gone: the sheet starts at its handle.
  await expect(page.locator('[data-studio-part="sheet-head"]')).toHaveCount(0)

  // The views still work from the row.
  await row.getByRole('radio', { name: 'Back', exact: true }).click()
  await expect(row.getByRole('radio', { name: 'Back', exact: true })).toHaveAttribute('aria-checked', 'true')
  await row.getByRole('radio', { name: 'Flat view' }).click()
  await expect(page.getByRole('radio', { name: 'Flat view' })).toHaveAttribute('aria-checked', 'true')
})

test('the tool drawer has three stops, a 48 px handle that answers a tap and the keyboard, and only the handle resizes it', async ({ page }) => {
  test.skip(!phone(page), 'A phone layout')
  await openStudio({ page })

  const handle = page.getByRole('separator', { name: 'Resize tools' })
  const stage = page.locator('[data-studio-part="stage"]')
  await expect(handle).toHaveAttribute('aria-valuetext', 'Tools half open')
  await expect(handle.locator('[data-drawer-handle]')).toBeVisible()

  // 48 px to touch: the handle and 8 px past each edge hit it.
  const grip = (await handle.boundingBox())!
  expect(grip.height).toBeGreaterThanOrEqual(32)
  const reach = await handle.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const at = (y: number) => node.contains(document.elementFromPoint(box.left + box.width / 2, y))
    return { above: at(box.top - 7), below: at(box.bottom + 7) }
  })
  expect(reach).toEqual({ above: true, below: true })

  // A tap moves it up a stop, and from the top back to the lowest; each is said.
  const half = (await stage.boundingBox())!.height
  await handle.click()
  await expect(handle).toHaveAttribute('aria-valuetext', 'Tools fully open')
  await expect(page.getByText('Tools fully open', { exact: true }).first()).toBeAttached()
  await expect.poll(async () => (await stage.boundingBox())!.height).toBeLessThan(half - 100)
  await handle.click()
  await expect(handle).toHaveAttribute('aria-valuetext', 'Tools lowered')
  await expect.poll(async () => (await stage.boundingBox())!.height).toBeGreaterThan(half + 100)
  await handle.click()
  await expect(handle).toHaveAttribute('aria-valuetext', 'Tools half open')

  // The keyboard: up and down a stop at a time, Home and End to the ends, Enter as a tap.
  await handle.focus()
  await page.keyboard.press('ArrowUp')
  await expect(handle).toHaveAttribute('aria-valuetext', 'Tools fully open')
  await page.keyboard.press('ArrowDown')
  await expect(handle).toHaveAttribute('aria-valuetext', 'Tools half open')
  await page.keyboard.press('Home')
  await expect(handle).toHaveAttribute('aria-valuetext', 'Tools lowered')
  await page.keyboard.press('Enter')
  await expect(handle).toHaveAttribute('aria-valuetext', 'Tools half open')

  // A drag on the handle settles on the nearest stop.
  const from = (await handle.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 - 60, { steps: 6 })
  await page.mouse.up()
  await expect(handle).toHaveAttribute('aria-valuetext', /Tools (half|fully) open/)
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowDown')
  await expect(handle).toHaveAttribute('aria-valuetext', 'Tools half open')

  // Scrolling the drawer's contents never resizes it.
  const before = (await stage.boundingBox())!.height
  const tools = page.locator('[data-studio-part="tools"]')
  const box = (await tools.boundingBox())!
  await page.mouse.move(box.x + 12, box.y + box.height / 2)
  await page.mouse.wheel(0, 400)
  await page.mouse.move(box.x + 12, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 12, box.y + box.height / 2 - 80, { steps: 5 })
  await page.mouse.up()
  await expect(tools).toHaveJSProperty('scrollTop', await tools.evaluate((node) => node.scrollTop))
  expect((await stage.boundingBox())!.height).toBe(before)
  await expect(handle).toHaveAttribute('aria-valuetext', 'Tools half open')
})

test('the tools keep a gutter each side, so a thumb there scrolls past the Graphics grid without picking a tile', async ({ page }) => {
  test.skip(!phone(page), 'A phone layout')
  await openStudio({ page })

  const tools = page.locator('[data-studio-part="tools"]')
  const padding = await tools.evaluate((node) => ({ left: parseFloat(getComputedStyle(node).paddingLeft), right: parseFloat(getComputedStyle(node).paddingRight) }))
  expect(padding.left).toBeGreaterThanOrEqual(24)
  expect(padding.right).toBeGreaterThanOrEqual(24)

  // A graphic tile in view: the gutter beside it is the scroller itself, not a tile.
  const tile = page.locator('[data-studio-part="tools"] button[draggable="true"]').first()
  await tile.scrollIntoViewIfNeeded()
  const tileBox = (await tile.boundingBox())!
  const inGutter = await tools.evaluate((node, y) => {
    const box = node.getBoundingClientRect()
    const left = document.elementFromPoint(box.left + 10, y)
    const right = document.elementFromPoint(box.right - 10, y)
    const isTool = (element: Element | null) => Boolean(element?.closest('button, a, input, [role="radio"], canvas'))
    return { left: !isTool(left) && node.contains(left), right: !isTool(right) && node.contains(right) }
  }, tileBox.y + tileBox.height / 2)
  expect(inGutter).toEqual({ left: true, right: true })

  // The Flat view's canvas keeps the same gutters.
  await page.locator('[data-stage-row]').getByRole('radio', { name: 'Flat view' }).click()
  const flat = page.locator('[data-hint-anchor="garment draw"]').filter({ has: page.locator('canvas') }).first()
  await expect(flat).toBeVisible()
  expect(await flat.evaluate((node) => parseFloat(getComputedStyle(node).paddingLeft))).toBeGreaterThanOrEqual(24)
})

test('Remove and the rest ride beside what is picked on the garment, not in a row of the tool panel', async ({ page }) => {
  await openStudio({ page })
  // A graphic from the library goes on the side in view, picked.
  await page.locator('[data-studio-part="tools"] button[draggable="true"]').first().click()

  const riding = page.getByTestId('riding-selection-actions')
  await expect(riding.getByRole('button', { name: /Remove/ })).toBeVisible({ timeout: 30_000 })
  // Beside the selection on the stage: inside the stage's box, not in the tools.
  const stage = page.locator('canvas[aria-describedby="studio-scene-description"]')
  const bar = (await riding.getByRole('toolbar').boundingBox())!
  const room = (await stage.boundingBox())!
  expect(bar.y).toBeGreaterThanOrEqual(room.y - 1)
  expect(bar.y + bar.height).toBeLessThanOrEqual(room.y + room.height + 1)
  await expect(page.locator('[data-studio-part="tools"]').getByTestId('selection-actions')).toHaveCount(0)
  // One bar, never two.
  await expect(page.getByTestId('selection-actions').filter({ visible: true })).toHaveCount(1)

  // It works from there.
  await riding.getByRole('button', { name: /Remove/ }).click()
  await expect(riding.getByRole('toolbar')).toHaveCount(0)
})

test('a wide screen shows none of the phone chrome', async ({ page }) => {
  test.skip(phone(page), 'A wide layout')
  await openStudio({ page })
  await expect(page.locator('[data-stage-row]')).toHaveCount(0)
  await expect(page.getByRole('separator', { name: 'Resize tools' })).toHaveCount(0)
  await expect(page.getByRole('radiogroup', { name: 'Camera' }).first()).toBeVisible()
})
