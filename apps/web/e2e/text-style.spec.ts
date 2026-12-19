import { type Page, expect, test } from '@playwright/test'

import { HOUSE_COPY } from '../src/lib/house-copy'
import { createTee } from './garment-step'
import { chooseTool, deleteAccounts, expectSaved, focusSide, newEmail, panelCanvas, signIn } from './helpers'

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
  await createTee({ page })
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

/** The Front side's ink: pixels off the paper, its columns' span, and the picture itself. */
async function frontInk({ page }: { page: Page }) {
  return panelCanvas({ page, panel: 'Front' }).evaluate((node) => {
    const canvas = node as HTMLCanvasElement
    const { data, width } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    const paper = [data[0]!, data[1]!, data[2]!]
    let [dark, left, right] = [0, width, 0]

    for (let at = 0; at < data.length; at += 4) {
      // Ink is dark: the word is black on the white tee, the outline red.
      if (data[at]! + data[at + 1]! + data[at + 2]! < 200 && paper.some((value, index) => Math.abs(value - data[at + index]!) > 40)) {
        const x = (at / 4) % width
        dark += 1
        left = Math.min(left, x)
        right = Math.max(right, x)
      }
    }

    return { dark, left, right, picture: canvas.toDataURL() }
  })
}

/** Bold, italic, underline and alignment (client mockups, 11 Dec), drawn and saved. */
test('a word takes bold, italic, underline and alignment, drawn on the flat side and back after a reload', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'text-bold' })
  emails.push(email)
  await page.setViewportSize({ width: 1366, height: 900 })
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  await chooseTool({ page, tool: 'Text' })
  // Shift + Enter breaks a line; Enter places the word.
  const box = page.getByPlaceholder('Your text')
  await box.click()
  await box.pressSequentially('BOLD')
  await box.press('Shift+Enter')
  await box.pressSequentially('MOVES ON')
  await box.press('Enter')
  await focusSide({ page, panel: 'Front' })

  const style = page.getByRole('group', { name: 'Style of BOLD / MOVES ON' }).first()
  const lines = page.getByRole('group', { name: 'Line alignment of BOLD / MOVES ON' }).first()
  await expect(style).toBeVisible()
  // The default face (Condensed) has a real bold and a slant: every button is on offer.
  await expect(style.getByRole('button', { name: 'Bold' })).toBeEnabled()
  await expect.poll(async () => (await frontInk({ page })).dark, { timeout: 15_000 }).toBeGreaterThan(200)
  const plain = await frontInk({ page })

  // Each style changes the drawing: bold and underline add ink, italic leans it, right moves the short line.
  await style.getByRole('button', { name: 'Bold' }).click()
  await expect(style.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await frontInk({ page })).dark, { timeout: 15_000 }).toBeGreaterThan(plain.dark)
  const bold = await frontInk({ page })

  await style.getByRole('button', { name: 'Italic' }).click()
  await expect.poll(async () => (await frontInk({ page })).picture !== bold.picture, { timeout: 15_000 }).toBe(true)
  const italic = await frontInk({ page })

  // ⌘U / Ctrl+U underlines the picked word, as the button does (desktop shortcut).
  await page.getByRole('button', { name: 'Undo' }).focus()
  await page.keyboard.press('ControlOrMeta+u')
  await expect(style.getByRole('button', { name: 'Underline' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await frontInk({ page })).dark, { timeout: 15_000 }).toBeGreaterThan(italic.dark)
  const underlined = await frontInk({ page })

  await lines.getByRole('button', { name: 'Align right' }).click()
  await expect(lines.getByRole('button', { name: 'Align right' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await frontInk({ page })).picture !== underlined.picture, { timeout: 15_000 }).toBe(true)
  const styled = await frontInk({ page })
  // The block keeps its width: only the short line moved inside it.
  expect(Math.abs(styled.right - underlined.right)).toBeLessThan(6)

  // Saved: the stored word has all four, and its two lines.
  await expect
    .poll(async () => {
      const designId = new URL(page.url()).searchParams.get('cloud')!
      return page.evaluate(async (id) => {
        const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
        const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
        const word = (await response.json()).head.content.panels.front.layers.find((layer: { kind: string }) => layer.kind === 'text')
        return { content: word?.content, bold: word?.bold, italic: word?.italic, underline: word?.underline, align: word?.align }
      }, designId)
    }, { timeout: 30_000 })
    .toEqual({ content: 'BOLD\nMOVES ON', bold: true, italic: true, underline: true, align: 'right' })

  await page.reload()
  await focusSide({ page, panel: 'Front' })
  await page.getByRole('complementary', { name: HOUSE_COPY.onTheCloth }).getByRole('button', { name: 'BOLD / MOVES ON', exact: true }).click()
  // The reopened side, the word picked again as it was, draws the same word once its faces are in.
  await expect
    .poll(
      async () => {
        const ink = await frontInk({ page })
        return Math.abs(ink.dark - styled.dark) / styled.dark < 0.02 && Math.abs(ink.left - styled.left) <= 3 && Math.abs(ink.right - styled.right) <= 3
      },
      { timeout: 20_000 },
    )
    .toBe(true)
  const again = page.getByRole('group', { name: 'Style of BOLD / MOVES ON' }).first()
  for (const name of ['Bold', 'Italic', 'Underline']) {
    await expect(again.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
  }
  await expect(page.getByRole('group', { name: 'Line alignment of BOLD / MOVES ON' }).first().getByRole('button', { name: 'Align right' })).toHaveAttribute('aria-pressed', 'true')

  // Script has one weight and already leans: Bold and Italic are off for it, and it says why.
  await chooseTool({ page, tool: 'Text' })
  await page.getByRole('group', { name: 'Font' }).getByRole('button', { name: 'Script' }).click()
  await expect(again.getByRole('button', { name: 'Bold' })).toBeDisabled()
  await expect(again.getByRole('button', { name: 'Italic' })).toBeDisabled()
  await expect(again.getByRole('button', { name: 'Underline' })).toBeEnabled()
  await expect(page.getByText('Script comes in one weight and already leans.').first()).toBeVisible()
})

// Evidence for the PR (docs/evidence/text-style-*.png): `TEXT_STYLE_EVIDENCE=1` only.
test('text style screenshots at 1366 and 392 wide', async ({ page }) => {
  test.skip(!process.env.TEXT_STYLE_EVIDENCE, 'writes docs/evidence screenshots on request')
  test.setTimeout(180_000)
  const email = newEmail({ label: 'text-shots' })
  emails.push(email)
  await page.setViewportSize({ width: 1366, height: 900 })
  await signIn({ page, email })
  await createTee({ page })
  await chooseTool({ page, tool: 'Text' })
  const box = page.getByPlaceholder('Your text')
  await box.click()
  await box.pressSequentially('BOLD')
  await box.press('Shift+Enter')
  await box.pressSequentially('MOVES ON')
  await box.press('Enter')
  const style = page.getByRole('group', { name: 'Style of BOLD / MOVES ON' }).first()
  for (const name of ['Bold', 'Italic', 'Underline']) {
    await style.getByRole('button', { name }).click()
  }
  await page.getByRole('group', { name: 'Line alignment of BOLD / MOVES ON' }).first().getByRole('button', { name: 'Align left' }).click()
  await expectSaved({ page })
  // Every face in, and the side redrawn with it.
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(4_000)
  await page.screenshot({ path: '../../docs/evidence/text-style-1366.png' })

  await page.setViewportSize({ width: 392, height: 850 })
  await page.waitForTimeout(1_500)
  const phoneStyle = page.getByRole('group', { name: /^Style of / }).first()
  await phoneStyle.scrollIntoViewIfNeeded()
  await page.screenshot({ path: '../../docs/evidence/text-style-392.png' })
})
