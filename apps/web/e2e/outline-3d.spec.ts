import { type Page, expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectSaved, focusSide, newEmail, panelCanvas, signIn } from './helpers'

/**
 * The side being edited is outlined on the 3D cloth (tester, 22 Nov), but a
 * line left there read as a flaw: red lines on a white dress (collaborator,
 * 5 Dec). It shows for a moment after a side switch (timed in
 * `selection-chrome.test.ts`) and while the pointer is over that side's 2D
 * panel; never at rest, and never in captured stills (`capturingAngles`).
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/**
 * Pixels of the middle of the 3D view tinted towards the accent. The cloth
 * is a neutral white, and the hairline outline is under a pixel wide on
 * screen, so it shows as a faint pink rather than the accent itself.
 */
async function accentPixels({ page }: { page: Page }) {
  // The fade after a switch or a leave is over well within this.
  await page.waitForTimeout(1_600)
  const box = (await page.locator('canvas[data-engine]').boundingBox())!
  const clip = { x: box.x + box.width * 0.25, y: box.y, width: box.width * 0.5, height: box.height - 96 }
  const picture = (await page.screenshot({ clip })).toString('base64')

  return page.evaluate(async (picture) => {
    const image = new Image()
    image.src = `data:image/png;base64,${picture}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    let accent = 0

    for (let at = 0; at < data.length; at += 4) {
      const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!]
      accent += r > 120 && r - g > 14 && r - b > 10 ? 1 : 0
    }

    return accent
  }, picture)
}

test('the side being edited is outlined on the cloth only while its 2D panel is pointed at', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'outline3d' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Draw' })
  await focusSide({ page, panel: 'Front' })
  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front', exact: true }).click()

  // At rest, away from the panels: plain cloth.
  await page.mouse.move(2, 2)
  const resting = await accentPixels({ page })
  expect(resting).toBeLessThan(20)

  // Pointing at the front's 2D panel outlines the front on the cloth…
  const box = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await expect.poll(() => accentPixels({ page }), { timeout: 20_000 }).toBeGreaterThan(resting + 60)

  // …and leaving it fades the outline out again.
  await page.mouse.move(2, 2)
  await expect.poll(() => accentPixels({ page }), { timeout: 20_000 }).toBeLessThan(20)
})
