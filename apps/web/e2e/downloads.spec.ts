import { readFile } from 'node:fs/promises'

import { type Page, expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, openPanel, signIn } from './helpers'

/**
 * The design downloads (M5) beside Download image: the 3D model (GLB)
 * and the spec sheet (PDF) for any design, and for a Pattern-mode design
 * its pieces as SVG and DXF. Each starts a download of the right type,
 * made in the browser.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function download({ page, label }: { page: Page; label: string }) {
  const files = page.getByTestId('download-files')
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), files.getByRole('button', { name: label }).click()])
  const bytes = await readFile((await file.path())!)
  return { name: file.suggestedFilename(), bytes, head: bytes.subarray(0, 16).toString('latin1') }
}

test('the 3D model, spec sheet and pattern pieces each download as their own file type', async ({ page }) => {
  test.setTimeout(300_000)
  const email = newEmail({ label: 'downloads' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expectSaved({ page })
  await openPanel({ page, name: 'Publish' })

  const files = page.getByTestId('download-files')
  await expect(files).toBeVisible()
  // Pattern pieces are offered only to a Pattern-mode design.
  await expect(files.getByRole('button', { name: 'Pattern (SVG)' })).toHaveCount(0)

  const model = await download({ page, label: '3D model (GLB)' })
  expect(model.name).toMatch(/^fashion-leader-[a-z0-9-]+-model-\d{4}-\d{2}-\d{2}\.glb$/)
  // glTF binary: magic "glTF", version 2, then the file's own length.
  expect(model.head.slice(0, 4)).toBe('glTF')
  expect(model.bytes.readUInt32LE(4)).toBe(2)
  expect(model.bytes.readUInt32LE(8)).toBe(model.bytes.length)

  const pack = await download({ page, label: 'Spec sheet (PDF)' })
  expect(pack.name).toMatch(/-spec-sheet-\d{4}-\d{2}-\d{2}\.pdf$/)
  expect(pack.head.startsWith('%PDF-1.4')).toBe(true)
  expect(pack.bytes.subarray(-6).toString('latin1')).toContain('%%EOF')
  await expect(files).toContainText('Spec sheet downloaded.')
  // The placement table and a Pantone field per colour (expert audit P1-3); the PDF's text is plain.
  const packText = pack.bytes.toString('latin1')
  expect(packText).toContain('(Artwork placement) Tj')
  expect(packText).toMatch(/Pantone TCX: _+/)

  // Pattern mode: the pieces drape, and the pattern files appear.
  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })
  await page.getByRole('switch', { name: 'Pattern', exact: true }).click()
  await expect(page.getByRole('switch', { name: 'Pattern', exact: true })).toBeChecked({ timeout: 30_000 })
  await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
  await expectSaved({ page })
  await openPanel({ page, name: 'Publish' })
  await expect(files.getByRole('button', { name: 'Pattern (SVG)' })).toBeVisible()

  const svg = await download({ page, label: 'Pattern (SVG)' })
  expect(svg.name).toMatch(/-pattern-\d{4}-\d{2}-\d{2}\.svg$/)
  const svgText = svg.bytes.toString('utf8')
  expect(svgText.startsWith('<?xml')).toBe(true)
  // True size: millimetres.
  expect(svgText).toMatch(/<svg [^>]*width="[\d.]+mm" height="[\d.]+mm"/)
  expect(svgText).toContain('data-piece="front"')

  const dxf = await download({ page, label: 'Pattern (DXF)' })
  expect(dxf.name).toMatch(/-pattern-\d{4}-\d{2}-\d{2}\.dxf$/)
  const dxfText = dxf.bytes.toString('latin1')
  expect(dxfText.startsWith('0\r\nSECTION\r\n2\r\nHEADER')).toBe(true)
  expect(dxfText.trimEnd().endsWith('0\r\nEOF')).toBe(true)

  // The draped garment, as a GLB too.
  const draped = await download({ page, label: '3D model (GLB)' })
  expect(draped.head.slice(0, 4)).toBe('glTF')
})
