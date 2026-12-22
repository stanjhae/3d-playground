import { expect, type Page, type TestInfo, test } from '@playwright/test'

import { chooseTool, createTee, deleteAccounts, expectSaved, fingers, newEmail, panelCanvas, showPanels, signIn } from './helpers'

/**
 * A word dragged on the T-shirt's flat front snaps to the body's centre
 * line, where the studio placed it, not to the panel's middle (22 Dec). The
 * front wraps round the body to the side seams, so the body's middle is 0.6
 * across it; a word nudged near the chest snapped to 0.5, 6 cm to the
 * wearer's right. By mouse at laptop width and by finger on a 392 px phone.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type Point = { x: number; y: number }

const touch = (testInfo: TestInfo) => testInfo.project.name === 'chromium-touch'

/** The saved front's word, and the template the design pins. */
async function saved({ page }: { page: Page }) {
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const { head } = await response.json()
    const word = (head.content.panels.front.layers as { kind: string; x: number }[]).find((layer) => layer.kind === 'text')
    return { template: head.content.template as { id: string; version: number }, x: word?.x ?? NaN }
  }, designId)
}

/** The word's middle on the flat front, and how many screen pixels a whole panel across is. */
async function flatWord({ page }: { page: Page }) {
  const canvas = panelCanvas({ page, panel: 'Front' })
  await expect(canvas).toHaveAttribute('data-selection-frame', /centre/)
  const box = (await canvas.boundingBox())!
  const frame = JSON.parse((await canvas.getAttribute('data-selection-frame'))!) as { centre: number[] }
  return { centre: { x: box.x + frame.centre[0]!, y: box.y + frame.centre[1]! }, across: box.width }
}

/** A drag by mouse, or by one finger on the phone. */
async function drag({ page, testInfo, from, to }: { page: Page; testInfo: TestInfo; from: Point; to: Point }) {
  if (touch(testInfo)) {
    await (await fingers({ page })).swipe([{ from, to }], 14)
    return
  }

  await page.mouse.move(from.x, from.y)
  await page.mouse.down()

  for (let step = 1; step <= 14; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 14, from.y + ((to.y - from.y) * step) / 14)
  }

  await page.mouse.up()
}

test('a word dragged on the T-shirt’s flat front snaps to the body’s centre line, not the panel’s middle', async ({ page }, testInfo) => {
  test.skip(!['chromium', 'chromium-touch'].includes(testInfo.project.name), 'Phone and laptop')
  test.setTimeout(180_000)

  if (touch(testInfo)) {
    await page.setViewportSize({ width: 392, height: 850 })
  }

  const email = newEmail({ label: 'centre-snap' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill('HELLO')
  await expect.poll(async () => (await saved({ page })).x, { timeout: 30_000 }).toBeGreaterThan(0)

  // A new T-shirt, the word placed on the body's centre line.
  const placed = await saved({ page })
  expect(placed.template).toEqual({ id: 'tee-crew-short', version: 8 })
  expect(placed.x).toBeCloseTo(0.6, 3)

  await showPanels({ page })

  // Dragged to 0.51: within a snap of the panel's middle, which is no longer a pull.
  let word = await flatWord({ page })
  await drag({ page, testInfo, from: word.centre, to: { x: word.centre.x - 0.09 * word.across, y: word.centre.y } })
  await expect.poll(async () => (await saved({ page })).x, { timeout: 30_000 }).toBeLessThan(0.56)
  const off = (await saved({ page })).x
  expect(off, 'not pulled to the panel’s middle').not.toBe(0.5)
  expect(off).toBeGreaterThan(0.495)
  expect(Math.abs(off - 0.51)).toBeLessThan(0.012)

  // Dragged back to 0.59: pulled onto the body's centre line, where it was placed.
  word = await flatWord({ page })
  await drag({ page, testInfo, from: word.centre, to: { x: word.centre.x + 0.08 * word.across, y: word.centre.y } })
  await expect.poll(async () => (await saved({ page })).x, { timeout: 30_000 }).toBe(0.6)
})
