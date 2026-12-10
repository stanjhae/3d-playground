import { type Page, expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectNoCspViolations, expectSaved, newEmail, openPanel, signIn, watchCsp } from './helpers'

/**
 * Uploads at Printful and Canva level: a warning when an image is placed
 * larger than it prints sharp, a tray of earlier uploads to place again,
 * removing a plain background as one undo step, and SVGs drawn to PNG in
 * the browser so the server still stores only PNG and JPEG.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type ImageLayer = { id: string; kind: string; assetId?: string; aspect?: number }

async function frontImages({ page }: { page: Page }): Promise<ImageLayer[]> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const layers = (await response.json()).head.content.panels.front.layers as ImageLayer[]
    return layers.filter((layer) => layer.kind === 'image')
  }, designId)
}

/** A PNG made in the page: plain magenta, or a red square on a white backdrop. */
async function pagePng({ page, size, logo = false }: { page: Page; size: number; logo?: boolean }) {
  const base64 = await page.evaluate(
    ({ side, withBackdrop }) => {
      const canvas = document.createElement('canvas')
      canvas.width = side
      canvas.height = side
      const context = canvas.getContext('2d')!
      context.fillStyle = withBackdrop ? '#ffffff' : '#ff00ff'
      context.fillRect(0, 0, side, side)

      if (withBackdrop) {
        context.fillStyle = '#d01020'
        context.fillRect(side / 4, side / 4, side / 2, side / 2)
      }

      return canvas.toDataURL('image/png').split(',')[1]!
    },
    { side: size, withBackdrop: logo },
  )
  return Buffer.from(base64, 'base64')
}

async function openNewDesign({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Upload' })
}

async function upload({ page, name, mimeType = 'image/png', buffer }: { page: Page; name: string; mimeType?: string; buffer: Buffer }) {
  const before = (await frontImages({ page })).length
  await page.locator('input[type="file"]').setInputFiles({ name, mimeType, buffer })
  await expect.poll(async () => (await frontImages({ page })).length, { timeout: 30_000 }).toBe(before + 1)
  return (await frontImages({ page })).at(-1)!
}

test('a small image placed large warns it may print blurry; a large one prints sharp', async ({ page }) => {
  test.setTimeout(150_000)
  await openNewDesign({ page, label: 'print-dpi' })

  await upload({ page, name: 'tiny.png', buffer: await pagePng({ page, size: 64 }) })
  const quality = page.getByTestId('print-quality')
  await expect(quality).toHaveAttribute('data-quality', /soft|blurry/)
  await expect(quality).toContainText(/print blurry at this size/)
  await expect(quality).toContainText(/pixels per inch/)

  // A gentle note by Publish too, which doesn't stop publishing.
  await openPanel({ page, name: 'Publish' })
  await expect(page.getByTestId('publish-print-note')).toContainText('may print blurry')

  await chooseTool({ page, tool: 'Upload' })
  await upload({ page, name: 'large.png', buffer: await pagePng({ page, size: 3000 }) })
  await expect(page.getByTestId('print-quality')).toHaveAttribute('data-quality', 'sharp')
  await expect(page.getByTestId('print-quality')).toContainText('Prints sharp at this size')

  // Its real size and place beside the shares of the side (expert audit P1-4), in cm or inches.
  const size = page.getByTestId('print-size')
  await expect(size).toContainText(/On the cloth: W/)
  await expect(size).toContainText(/× H \d+\.\d cm/)
  await expect(page.getByTestId('print-position')).toContainText(/top edge \d+\.\d cm (below|above) the top of the side; (centred on|centre \d+\.\d cm (left|right) of) the side’s centre line/)
  const width = size.getByRole('textbox', { name: 'Print width, centimetres' })
  await width.fill('20')
  await width.press('Enter')
  await expect(size).toHaveAttribute('data-width-cm', /^(19\.[5-9]|20\.[0-4])$/)
  await size.getByRole('button', { name: 'Inches' }).click()
  await expect(size.getByRole('textbox', { name: 'Print width, inches' })).toHaveValue(/^7\.[7-9]$/)
  // One setting for the studio, kept in this browser.
  expect(await page.evaluate(() => window.localStorage.getItem('flv.studio.printUnit'))).toBe('in')
})

test('an earlier upload is placed again from the tray without uploading it twice', async ({ page, context }) => {
  test.setTimeout(150_000)
  const violations = await watchCsp({ context })
  await openNewDesign({ page, label: 'tray' })
  const placed = await upload({ page, name: 'mark.png', buffer: await pagePng({ page, size: 120 }) })

  const tray = page.getByRole('region', { name: 'Your uploads' })
  const earlier = tray.getByRole('button', { name: /^Place upload from .*, 120 × 120 pixels$/ })
  await expect(earlier).toHaveCount(1, { timeout: 30_000 })
  await expect(earlier.locator('img')).toHaveJSProperty('complete', true)

  const reserved: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/flp/assets') {
      reserved.push(request.url())
    }
  })
  await earlier.click()

  await expect.poll(async () => (await frontImages({ page })).map((layer) => layer.assetId), { timeout: 30_000 }).toEqual([
    placed.assetId,
    placed.assetId,
  ])
  expect(reserved).toEqual([])
  expectNoCspViolations({ violations })
})

test('remove background saves a new PNG as one undo step, and Undo brings back the original', async ({ page }) => {
  test.setTimeout(180_000)
  await openNewDesign({ page, label: 'remove-bg' })
  const original = await upload({ page, name: 'logo.png', buffer: await pagePng({ page, size: 400, logo: true }) })

  await page.getByRole('button', { name: /^Remove background of / }).click()
  const tool = page.getByRole('group', { name: /^Remove background of / })
  await expect(tool.getByRole('img', { name: 'Preview with the background removed' })).toBeVisible()
  await expect(tool.getByRole('slider', { name: 'Background tolerance' })).toBeVisible()
  await expect(tool).toContainText('Undo brings it back')
  await tool.getByRole('button', { name: 'Remove background', exact: true }).click()

  await expect
    .poll(async () => (await frontImages({ page }))[0]?.assetId, { timeout: 30_000 })
    .not.toBe(original.assetId)
  const cleared = (await frontImages({ page }))[0]!
  expect(cleared.id).toBe(original.id)
  expect(cleared.aspect).toBe(original.aspect)
  await expect(page.getByRole('region', { name: 'Your uploads' }).getByRole('button', { name: /400 × 400 pixels$/ })).toHaveCount(1)

  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(async () => (await frontImages({ page }))[0]?.assetId, { timeout: 30_000 }).toBe(original.assetId)
})

test('an SVG is drawn to a PNG and placed; one with a script or outside link is refused', async ({ page }) => {
  test.setTimeout(150_000)
  await openNewDesign({ page, label: 'svg' })

  const logo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#1040d0"/></svg>'
  const placed = await upload({ page, name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(logo) })
  expect(placed.aspect).toBe(2)
  await expect(page.locator('p[role="alert"]')).toHaveCount(0)
  // Drawn large, so it prints sharp at its starting size.
  await expect(page.getByTestId('print-quality')).toHaveAttribute('data-quality', 'sharp')

  for (const body of ['<script>alert(1)</script>', '<image href="https://example.test/a.png" width="10" height="10"/>']) {
    const unsafe = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">${body}</svg>`
    await page.locator('input[type="file"]').setInputFiles({ name: 'unsafe.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(unsafe) })
    await expect(page.locator('p[role="alert"]')).toHaveText(
      'Upload failed: This SVG has scripts or links to other files. Save it as a plain SVG, or as a PNG.',
    )
  }

  await page.waitForTimeout(2_000)
  expect(await frontImages({ page })).toHaveLength(1)
})

test('the first upload asks once that the artwork is yours; cancelling uploads nothing', async ({ page }) => {
  test.setTimeout(120_000)
  await openNewDesign({ page, label: 'artwork-rights' })
  const button = page.getByRole('button', { name: 'Upload image' })
  const dialog = page.getByRole('dialog', { name: 'Upload your own artwork' })
  let choosers = 0
  page.on('filechooser', () => {
    choosers += 1
  })

  // Cancelled: no file picker, and it asks again next time.
  await button.click()
  await expect(dialog).toContainText('Only upload images you made or have permission to use.')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  expect(choosers).toBe(0)

  // Confirmed: the file picker opens.
  await button.click()
  const first = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'I own it or may use it' }).click()
  await first

  // Then never again for this account, even after a reload.
  await page.reload()
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Upload' })
  const again = page.waitForEvent('filechooser')
  await button.click()
  await again
  await expect(dialog).toHaveCount(0)
})
