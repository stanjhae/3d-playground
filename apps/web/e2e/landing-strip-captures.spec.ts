import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { type Locator, type Page, expect, test } from '@playwright/test'

import { chooseTool, focusSide, openPanel, panelCanvas } from './helpers'

/**
 * Bakes the landing's studio strip (`StudioStrip`, "This is a taste. In
 * the studio:"): one real capture of the editor per feature, written as
 * `public/landing/studio-<id>.webp`, 320 × 240 and encoded by the browser.
 * Runs only on request, against a dev server with beta's flags and no
 * sign-in required (a guest studio):
 *
 *   CAPTURE=1 E2E_BASE_URL=http://localhost:5197 pnpm e2e landing-strip-captures --project chromium
 *
 * with the dev server started as
 *   VITE_FLP_REQUIRE_AUTH=false VITE_FLP_TRIMS=true VITE_FLP_SKETCH=true pnpm dev --port 5197
 */

test.skip(!process.env.CAPTURE, 'Set CAPTURE=1 to bake the landing strip pictures')
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })

const OUT = (id: string) => fileURLToPath(new URL(`../public/landing/studio-${id}.webp`, import.meta.url))
const SIZE = { width: 320, height: 240 }

/** The studio, fresh: a guest's tee with nothing on it. */
async function freshTee({ page }: { page: Page }) {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.goto('/create?step=design&garment=tee')
  await expect(scene(page)).toBeVisible({ timeout: 30_000 })
  await page.evaluate(async () => {
    const { useEditorStore } = await import('/src/lib/editor-store.ts')
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().setCameraPreset({ cameraPreset: 'front' })
  })
  await page.waitForTimeout(2_000)
}

const scene = (page: Page) => page.getByRole('img', { name: /^3D preview: / })

/** A 4:3 picture of `target`, centred on it, `zoom` times tighter than its own box, as WebP. */
async function bake({ page, id, target, also, zoom = 1 }: { page: Page; id: string; target: Locator; also?: Locator; zoom?: number }) {
  await page.waitForTimeout(3_000)
  let box = (await target.boundingBox())!
  const extra = also ? (await also.boundingBox())! : null

  if (extra) {
    const x = Math.min(box.x, extra.x)
    const y = Math.min(box.y, extra.y)
    box = { x, y, width: Math.max(box.x + box.width, extra.x + extra.width) - x, height: Math.max(box.y + box.height, extra.y + extra.height) - y }
  }

  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  let height = Math.min(box.height, (box.width * 3) / 4) / zoom
  let width = (height * 4) / 3
  height = Math.round(height)
  width = Math.round(width)
  const png = await page.screenshot({ clip: { x: centre.x - width / 2, y: centre.y - height / 2, width, height } })
  const webp = await page.evaluate(
    async ({ data, size }) => {
      const raw = atob(data)
      const input = new Uint8Array(raw.length)
      for (let index = 0; index < raw.length; index += 1) input[index] = raw.charCodeAt(index)
      const bitmap = await createImageBitmap(new Blob([input], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(size.width, size.height)
      const context = canvas.getContext('2d')!
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, size.width, size.height)
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let binary = ''
      bytes.forEach((byte) => (binary += String.fromCharCode(byte)))
      return btoa(binary)
    },
    { data: png.toString('base64'), size: SIZE },
  )
  writeFileSync(OUT(id), Buffer.from(webp, 'base64'))
}

async function stroke({ page, from, to }: { page: Page; from: [number, number]; to: [number, number] }) {
  const box = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 14 })
  await page.mouse.up()
}

test('bake the studio strip', async ({ page }) => {
  test.setTimeout(300_000)

  // Drawing: brush strokes in two inks on the front, seen on the 3D tee.
  await freshTee({ page })
  await chooseTool({ page, tool: 'Draw' })
  await focusSide({ page, panel: 'Front' })
  await stroke({ page, from: [0.3, 0.35], to: [0.7, 0.4] })
  await stroke({ page, from: [0.35, 0.5], to: [0.65, 0.6] })
  await page.evaluate(async () => {
    const { useEditorStore } = await import('/src/lib/editor-store.ts')
    useEditorStore.getState().setPaintColor({ paintColor: '#6b1d2a' })
  })
  await stroke({ page, from: [0.3, 0.65], to: [0.7, 0.7] })
  await bake({ page, id: 'draw', target: scene(page), zoom: 1.2 })

  // Fabrics and patterns: a navy check, on the Garment step, where the 3D view is largest.
  await freshTee({ page })
  await page.goto('/create?step=select&garment=tee')
  await expect(scene(page)).toBeVisible({ timeout: 30_000 })
  await page.evaluate(async () => {
    const { useEditorStore } = await import('/src/lib/editor-store.ts')
    const state = useEditorStore.getState()
    state.applyBaseColor({ color: '#2f4a6d' })
    state.setBasePattern({ patternId: 'check' })
    useEditorStore.getState().setBaseStyle({ colors: ['#2f4a6d', '#e9e4d8'], period: 0.05 })
  })
  // The cloth's pattern texture is drawn after the colour.
  await page.waitForTimeout(6_000)
  await bake({ page, id: 'fabrics', target: scene(page), zoom: 1.2 })

  // Pockets and buttons, placed on the front and sewn on in 3D.
  await freshTee({ page })
  await chooseTool({ page, tool: 'Pockets & buttons' })
  const trims = page.getByTestId('garment-trims')
  await focusSide({ page, panel: 'Front' })
  const front = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  await trims.getByRole('button', { name: 'Add pocket' }).click()
  await page.mouse.click(front.x + front.width * 0.65, front.y + front.height * 0.35)
  await trims.getByRole('button', { name: 'Add button' }).click()
  await page.mouse.click(front.x + front.width * 0.5, front.y + front.height * 0.2)
  await page.waitForTimeout(4_000)
  await bake({ page, id: 'trims', target: scene(page), zoom: 1.2 })

  // More garments: the Garment panel's gallery.
  await freshTee({ page })
  await openPanel({ page, name: 'Garment' })
  await page.getByRole('button', { name: 'Dresses', exact: true }).click()
  await bake({ page, id: 'garments', target: page.getByRole('navigation', { name: 'Garment gallery' }).getByRole('button', { name: /^Overall dress/ }),
    also: page.getByRole('button', { name: 'Tops', exact: true }),
  })

  // Your own uploads: the project's own mark, on the front.
  await freshTee({ page })
  await chooseTool({ page, tool: 'Upload' })
  await page.locator('input[type="file"]').first().setInputFiles(fileURLToPath(new URL('../public/icon-512.png', import.meta.url)))
  await page.waitForTimeout(5_000)
  await bake({ page, id: 'uploads', target: scene(page), zoom: 1.2 })

  // Draw your own garment: a starter sketch read as a garment.
  await freshTee({ page })
  await openPanel({ page, name: 'Garment' })
  await page.getByRole('button', { name: /^Change the shape/ }).click()
  await page.getByTestId('sketch-entry').getByRole('button', { name: 'Draw it as a sketch' }).click()
  const studio = page.getByTestId('sketch-studio')
  await studio.getByRole('button', { name: 'Boxy tee' }).click()
  await expect(studio.getByTestId('sketch-family')).toBeVisible()
  await bake({ page, id: 'sketch', target: studio.getByTestId('sketch-surface') })
})
