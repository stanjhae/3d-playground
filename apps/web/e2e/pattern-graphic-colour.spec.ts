import { type Page, expect, test } from '@playwright/test'

import { HOUSE_COPY } from '../src/lib/house-copy'
import { chooseTool, deleteAccounts, expectSaved, graphicTile, newEmail, signIn, createTee, openEntry, pickPattern } from './helpers'

/**
 * Recolouring a library graphic, and the cloth pattern's colours, size and
 * turn (2 Dec), each saved with the design and back after a reload.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type Content = {
  base: { kind: string; motif?: string; colors?: string[]; period?: number; angle?: number }
  panels: Record<string, { layers: { kind: string; recolor?: Record<string, string> }[] }>
}

/** The stored design, read through the API: a "Saved" from an earlier change isn't enough. */
async function savedContent({ page }: { page: Page }): Promise<Content> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head.content
  }, designId)
}

async function newTee({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
}

test('a library graphic is recoloured, drawn in its new colour, and keeps it after a reload', async ({ page }) => {
  test.setTimeout(120_000)
  await newTee({ page, label: 'recolour' })
  await chooseTool({ page, tool: 'Graphics' })
  await graphicTile({ page, label: 'Anchor' }).click()
  await expectSaved({ page })

  // One swatch per colour the anchor paints with; its ink outline is used most, so first.
  const colours = page.getByRole('group', { name: 'Colours of Anchor' })
  await expect(colours.getByRole('button').first()).toHaveAttribute('aria-label', 'Colour 1, Ink')
  await colours.getByRole('button').first().click()
  await page.getByRole('group', { name: 'New colour for colour 1' }).getByRole('button', { name: 'Oxblood' }).click()
  await expect(colours.getByRole('button').first()).toHaveAttribute('aria-label', 'Colour 1, Oxblood')

  const image = async () => (await savedContent({ page })).panels.front!.layers.find((layer) => layer.kind === 'image')
  await expect.poll(async () => (await image())?.recolor, { timeout: 30_000 }).toEqual({ '#1a1c22': '#6b1d2a' })

  // The front panel draws the outline in oxblood.
  const front = page.locator('canvas[aria-label^="Design panel Front"]')
  await expect
    .poll(
      () =>
        front.evaluate((canvas: HTMLCanvasElement) => {
          const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
          let oxblood = 0

          for (let index = 0; index < data.length; index += 4) {
            const [r, g, b] = [data[index]!, data[index + 1]!, data[index + 2]!]

            if (Math.abs(r - 107) < 14 && Math.abs(g - 29) < 14 && Math.abs(b - 42) < 14) {
              oxblood += 1
            }
          }

          return oxblood
        }),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(20)

  await page.reload()
  await page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth }).getByRole('button', { name: 'Anchor', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Colours of Anchor' }).getByRole('button').first()).toHaveAttribute('aria-label', 'Colour 1, Oxblood')

  // Original colours puts the anchor back as drawn, and the field goes.
  await page.getByRole('button', { name: 'Original colours' }).click()
  await expect
    .poll(async () => {
      const placed = await image()
      return placed ? 'recolor' in placed : 'no image'
    }, { timeout: 30_000 })
    .toBe(false)
})

test('the cloth pattern takes both colours, a size and an angle, and keeps them after a reload', async ({ page }) => {
  test.setTimeout(120_000)
  await newTee({ page, label: 'pattern-style' })
  await pickPattern({ page, name: 'Leopard' })
  const controls = page.getByTestId('base-pattern-controls')
  await expect(controls).toBeVisible()
  await controls.getByRole('group', { name: 'Pattern colour' }).getByRole('button', { name: 'Pattern Oxblood' }).click()

  // The previews follow the pattern's colours.
  const stripe = page.getByRole('button', { name: 'Stripe', exact: true }).locator('span[style]')
  await expect
    .poll(() =>
      stripe.evaluate(async (tile: HTMLElement) => {
        const image = new Image()
        image.src = tile.style.backgroundImage.slice(5, -2)
        await image.decode()
        const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        const { data } = context.getImageData(0, 0, image.width, image.height)
        let oxblood = 0
        for (let at = 0; at < data.length; at += 4) oxblood += Math.abs(data[at]! - 107) + Math.abs(data[at + 1]! - 29) + Math.abs(data[at + 2]! - 42) < 12 ? 1 : 0
        return oxblood / (data.length / 4)
      }),
    )
    .toBeGreaterThan(0.2)

  // Each key press on a slider is one step: size 8% → 18%, angle 0° → 45°.
  const size = controls.getByRole('slider', { name: 'Pattern size' })
  await size.focus()
  for (let step = 0; step < 10; step += 1) {
    await page.keyboard.press('ArrowRight')
  }
  const angle = controls.getByRole('slider', { name: 'Pattern angle' })
  await angle.focus()
  for (let step = 0; step < 9; step += 1) {
    await page.keyboard.press('ArrowRight')
  }
  await angle.blur()

  await expect
    .poll(async () => (await savedContent({ page })).base, { timeout: 30_000 })
    .toMatchObject({ kind: 'motif', motif: 'leopard', colors: [expect.any(String), '#6b1d2a'], period: 0.18 })
  expect((await savedContent({ page })).base.angle).toBeCloseTo(Math.PI / 4, 5)
  // The repeat in cm on the cloth (expert audit P1-4).
  await expect(controls).toContainText(/\d+\.\d cm repeat/)

  await page.reload()
  await openEntry({ page, id: 'patterns' })
  await expect(page.getByTestId('base-pattern-controls').getByRole('slider', { name: 'Pattern size' })).toHaveValue('0.18')
  await expect(page.getByTestId('base-pattern-controls').getByRole('slider', { name: 'Pattern angle' })).toHaveValue('45')
  await expect(page.getByTestId('base-pattern-controls').getByRole('button', { name: 'Pattern Oxblood' })).toHaveAttribute('aria-pressed', 'true')
})
