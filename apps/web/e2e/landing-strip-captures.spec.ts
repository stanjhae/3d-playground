import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { type Locator, type Page, expect, test } from '@playwright/test'

import { LANDING_COPY } from '../src/lib/landing-copy'
import { createGarment } from './blank-design'
import { openPatternPieces, openSketchStep } from './garment-step'
import { chooseTool, deleteAccounts, expectSaved, focusSide, graphicTile, materialsTab, newEmail, openPanel, panelCanvas, showPanels, signIn, pickPattern } from './helpers'

/**
 * Bakes the landing's studio strip (`StudioStrip`, "This is a taste. In
 * the studio:"): one real capture of the studio per thing it does, in the
 * order of `LANDING_COPY.strip.items`, written as
 * `public/landing/studio-<id>.webp`, 320 × 240 and encoded by the browser.
 * Runs only on request, against the suite's own dev server and local
 * Supabase (every flag on, a signed-in studio, as `pnpm e2e` runs):
 *
 *   CAPTURE=1 pnpm e2e landing-strip-captures --project chromium
 */

test.skip(!process.env.CAPTURE, 'Set CAPTURE=1 to bake the landing strip pictures')
test.use({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 })

const OUT = (id: string) => fileURLToPath(new URL(`../public/landing/studio-${id}.webp`, import.meta.url))
const SIZE = { width: 320, height: 240 }
const scene = (page: Page) => page.getByRole('img', { name: /^3D preview: / })

/** One editor store action (dev server only). */
function store({ page, action, args }: { page: Page; action: string; args: Record<string, unknown> }) {
  return page.evaluate(
    async ({ action, args }) => {
      const { useEditorStore } = await import('/src/lib/editor-store.ts')
      const state = useEditorStore.getState() as unknown as Record<string, (input: unknown) => unknown>
      return state[action]!(args)
    },
    { action, args },
  )
}

/** Lets go of whatever is picked, so no handles show in the picture. */
async function letGo({ page }: { page: Page }) {
  await store({ page, action: 'selectLayer', args: { selectedLayerId: null } })
  await page.keyboard.press('Escape')
}

/** A 4:3 picture of `target`, centred on it, `zoom` times tighter than its own box, as WebP. */
async function bake({ page, id, target, zoom = 1, settle = 2_500 }: { page: Page; id: string; target: Locator; zoom?: number; settle?: number }) {
  // The page's own Feedback tab sits over the stage's edge: not part of the studio.
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-feedback-button]')?.style.setProperty('display', 'none'))
  await target.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'center' }))
  await page.waitForTimeout(settle)
  const box = (await target.boundingBox())!
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const height = Math.round(Math.min(box.height, (box.width * 3) / 4) / zoom)
  const width = Math.round((height * 4) / 3)
  const clip = { x: centre.x - width / 2, y: centre.y - height / 2, width, height }
  // Playwright trims a clip to the window, which would then be stretched to 4:3.
  const view = page.viewportSize()!
  expect(clip.x >= 0 && clip.y >= 0 && clip.x + width <= view.width && clip.y + height <= view.height, `the ${id} picture is inside the window`).toBe(true)
  const png = await page.screenshot({ clip })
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
  baked.push(id)
}

const baked: string[] = []

/** A new, signed-in tee design, open in the studio, the 3D view facing front. */
async function newTee({ page }: { page: Page }) {
  await createGarment({ page, garment: 'tee' })
  await expect(scene(page)).toBeVisible({ timeout: 60_000 })
  await store({ page, action: 'setCameraPreset', args: { cameraPreset: 'front' } })
  await page.waitForTimeout(1_500)
}

async function stroke({ page, from, to }: { page: Page; from: [number, number]; to: [number, number] }) {
  const box = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 14 })
  await page.mouse.up()
}

test('bake the studio strip', async ({ page }) => {
  test.setTimeout(600_000)
  page.setDefaultTimeout(30_000)
  const email = newEmail({ label: 'strip' })

  try {
    await signIn({ page, email })

    // Garments: the new-design gallery.
    await page.goto('/studio?new=true')
    // Centred on the coloured jackets, with their neighbours round them.
    await bake({ page, id: 'garments', target: page.locator('[data-garment-tile="bomber"]'), zoom: 0.45 })

    // Colour, fabric, pattern: one tee, three looks, each seen up close.
    await newTee({ page })
    await openPanel({ page, name: 'Colour & fabric' })
    await materialsTab({ page, name: 'Colour' })
    await page.getByRole('button', { name: 'Oxblood', exact: true }).click()
    await bake({ page, id: 'colour', target: scene(page), zoom: 1.25 })
    // Denim, in its own indigo, so it reads as denim.
    await store({ page, action: 'applyBaseColor', args: { color: '#2f4a6d' } })
    await materialsTab({ page, name: 'Fabric' })
    await page.getByRole('button', { name: 'Denim Heavy', exact: true }).click()
    await bake({ page, id: 'fabric', target: scene(page), zoom: 2.2, settle: 5_000 })
    await pickPattern({ page, name: 'Houndstooth' })
    await store({ page, action: 'setBaseStyle', args: { colors: ['#1f2a44', '#f3efe6'] } })
    await bake({ page, id: 'patterns', target: scene(page), zoom: 1.25, settle: 5_000 })

    // Drawing, in two inks, on the front.
    await newTee({ page })
    await chooseTool({ page, tool: 'Draw' })
    await showPanels({ page })
    await focusSide({ page, panel: 'Front' })
    await store({ page, action: 'setPaintColor', args: { paintColor: '#e0141f' } })
    await stroke({ page, from: [0.3, 0.35], to: [0.7, 0.4] })
    await stroke({ page, from: [0.35, 0.5], to: [0.65, 0.6] })
    await store({ page, action: 'setPaintColor', args: { paintColor: '#1f2a44' } })
    await stroke({ page, from: [0.3, 0.65], to: [0.7, 0.7] })
    await bake({ page, id: 'draw', target: scene(page), zoom: 1.25 })

    // Words.
    await chooseTool({ page, tool: 'Text' })
    await page.getByPlaceholder('Your text').fill('ATELIER')
    await page.getByPlaceholder('Your text').press('Enter')
    await letGo({ page })
    await bake({ page, id: 'text', target: scene(page), zoom: 1.05 })

    // Graphics, on a fresh tee.
    await newTee({ page })
    await chooseTool({ page, tool: 'Graphics' })
    await page.getByPlaceholder(/^Search: /).fill('rose')
    await graphicTile({ page, label: 'Rose' }).click()
    await letGo({ page })
    await bake({ page, id: 'graphics', target: scene(page), zoom: 1.25 })

    // Pockets and buttons, sewn on in 3D, on cloth of their own.
    await newTee({ page })
    await store({ page, action: 'applyBaseColor', args: { color: '#6f8a5a' } })
    await chooseTool({ page, tool: 'Pockets & buttons' })
    const trims = page.getByTestId('garment-trims')
    await showPanels({ page })
    await focusSide({ page, panel: 'Front' })
    const front = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
    await trims.getByRole('button', { name: 'Add pocket' }).click()
    await page.mouse.click(front.x + front.width * 0.68, front.y + front.height * 0.46)
    await trims.getByRole('button', { name: 'Add button' }).click()
    await page.mouse.click(front.x + front.width * 0.68, front.y + front.height * 0.4)
    await letGo({ page })
    await bake({ page, id: 'trims', target: scene(page), zoom: 1.5, settle: 5_000 })

    // Shaping by points: the pattern editor's pieces and their points.
    await expectSaved({ page })
    const editor = await openPatternPieces({ page })
    await editor.getByRole('button', { name: 'Expand' }).click()
    await expect(editor).toHaveAttribute('data-expanded', 'true')
    await editor.locator('[data-point="front:neckC"]').focus()
    await bake({ page, id: 'shape', target: page.locator('[data-piece-fill="front"]'), zoom: 0.8 })
    await editor.getByRole('button', { name: 'Done' }).click()

    // Edit sketch: the outline the garment is cut from, with its points.
    await newTee({ page })
    const sketch = (await openSketchStep({ page })).getByTestId('sketch-editor')
    await expect(sketch.locator('[data-sketch-point]').first()).toBeVisible()
    await bake({ page, id: 'sketch', target: sketch.getByTestId('sketch-surface'), zoom: 1.05 })

    // On a model, in a setting: the photoshoot on the Publish step.
    await newTee({ page })
    await openPanel({ page, name: 'Colour & fabric' })
    await materialsTab({ page, name: 'Colour' })
    await page.getByRole('button', { name: 'Ivory', exact: true }).click()
    await chooseTool({ page, tool: 'Graphics' })
    await page.getByPlaceholder(/^Search: /).fill('sunflower')
    await graphicTile({ page, label: 'Sunflower' }).click()
    await openPanel({ page, name: 'Publish' })
    await page.getByRole('button', { name: 'Long line · Female', exact: true }).click()
    await page.getByRole('radiogroup', { name: 'Background' }).getByRole('radio', { name: 'Beach', exact: true }).click()
    await bake({ page, id: 'shoot', target: scene(page), zoom: 1, settle: 6_000 })

    expect(baked.sort()).toEqual(LANDING_COPY.strip.items.map((item) => item.id).sort())
  } finally {
    await deleteAccounts({ emails: [email] })
  }
})
