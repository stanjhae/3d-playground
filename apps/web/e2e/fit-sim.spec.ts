import { type Page, expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, signIn, createTee } from './helpers'

/**
 * Size & fit on the try-on: pick a size, read how it fits, and colour the
 * garment with the fit map: tight, comfortable, loose. A view setting: the saved design doesn't change.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function savedContent({ page }: { page: Page }) {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return JSON.stringify((await response.json()).head.content)
  }, designId)
}

/** How many strongly coloured pixels the middle of the scene has (the fit map's blue for loose; the cloth and skin are pale). */
async function colouredPixels({ page }: { page: Page }) {
  await page.waitForTimeout(2_000)
  const box = (await page.locator('canvas[data-engine]').boundingBox())!
  const clip = { x: box.x + box.width * 0.3, y: box.y, width: box.width * 0.4, height: box.height - 96 }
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
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let at = 0; at < data.length; at += 4) {
      const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!]
      // Blue-green to blue: nothing else on the stage is.
      if (b > r + 40 && g > r + 10) count += 1
    }
    return count
  }, picture)
}

test('try-on: a size changes the garment and its fit in plain words, and the fit map colours the garment', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'fitsim' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'share')
  await page.goto(url.toString())
  await expectSaved({ page })

  // The panel shows once a figure is on (it's saved with the design, so it may already be).
  const figure = page.getByRole('button', { name: 'Broad · Male', exact: true })
  if ((await figure.getAttribute('aria-pressed')) !== 'true') {
    await figure.click()
  }
  await expect(figure).toHaveAttribute('aria-pressed', 'true')
  // The figure itself is saved with the design; wait for that save before comparing.
  await expect.poll(async () => JSON.parse(await savedContent({ page })).avatar?.id, { timeout: 20_000 }).toBe('atelier-broad')
  await expectSaved({ page })
  const before = await savedContent({ page })

  const sizes = page.getByRole('radiogroup', { name: 'Garment size' })
  await expect(sizes.getByRole('radio', { name: 'M', exact: true })).toHaveAttribute('aria-checked', 'true')
  const summary = page.getByTestId('fit-summary')
  await expect(summary).toHaveText(/^(Tight|Comfortable|Loose) /, { timeout: 60_000 })
  const medium = (await summary.textContent())!
  // Words for someone buying clothes: no numbers, no strain.
  expect(medium).not.toMatch(/\d|%|strain/i)

  await sizes.getByRole('radio', { name: 'XS', exact: true }).click()
  await expect(summary).toContainText(/Tight at the chest/, { timeout: 20_000 })
  await expect(summary).toContainText('Try S for more room.')
  await sizes.getByRole('radio', { name: 'XXL', exact: true }).click()
  await expect(summary).toContainText(/loose/i, { timeout: 20_000 })
  const plain = await colouredPixels({ page })
  const fitMap = page.getByRole('button', { name: 'Fit map', exact: true })
  await fitMap.click()
  await expect(fitMap).toHaveAttribute('aria-pressed', 'true')
  const key = page.getByLabel('Fit map key')
  await expect(key.getByRole('listitem')).toHaveText([/^Tight: touches the body/, /^Comfortable: room to move/, /^Loose: hangs away from the body/])
  await expect.poll(() => colouredPixels({ page }), { timeout: 20_000 }).toBeGreaterThan(plain + 500)

  await fitMap.click()
  await expect(page.getByLabel('Fit map key')).toHaveCount(0)

  // Nothing of the size or the map is saved with the design.
  await page.waitForTimeout(1_500)
  expect(await savedContent({ page })).toBe(before)
})
