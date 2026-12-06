import { type Page, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Print fidelity captures (collaborator point 8, 6 Dec): fills and checks
 * across the seams, a graphic over the side seam, and white cloth, on each
 * printable garment at Front, 3/4, Back and the sleeves, at 1366×768.
 * Not part of the normal suite: run with PRINT_FIDELITY=1 (and
 * PRINT_FIDELITY_OUT=<dir> to name where the PNGs go).
 */

test.skip(!process.env.PRINT_FIDELITY, 'print fidelity captures only (PRINT_FIDELITY=1)')

const OUT = process.env.PRINT_FIDELITY_OUT ?? 'test-results/print-fidelity'
const PRESETS = (process.env.PRINT_FIDELITY_PRESETS ?? 'front,threeQuarter,back,left,right').split(',')
const ONLY = process.env.PRINT_FIDELITY_ONLY?.split(',')

type Variant = {
  key: string
  template: string
  base: Record<string, unknown>
  /** A check fill on every side. */
  fill?: 'check' | 'image'
  /** A graphic over the front's side seam. */
  seamGraphic?: boolean
}

const NAVY_CHECK = { kind: 'check', colors: ['#f4f4f2', '#1f3a8a'], period: 0.06 }

const VARIANTS: Variant[] = [
  { key: 'tee-fill-check', template: 'tee-crew-short', base: { kind: 'solid', color: '#ffffff' }, fill: 'check', seamGraphic: true },
  { key: 'tee-base-check', template: 'tee-crew-short', base: NAVY_CHECK },
  { key: 'tee-fill-image', template: 'tee-crew-short', base: { kind: 'solid', color: '#ffffff' }, fill: 'image' },
  { key: 'dress-white', template: 'dress', base: { kind: 'solid', color: '#ffffff' } },
  { key: 'dress-fill-check', template: 'dress', base: { kind: 'solid', color: '#ffffff' }, fill: 'check' },
  { key: 'dress-base-check', template: 'dress', base: NAVY_CHECK },
  { key: 'crop-fill-check', template: 'crop', base: { kind: 'solid', color: '#ffffff' }, fill: 'check' },
  { key: 'hoodie-fill-check', template: 'hoodie', base: { kind: 'solid', color: '#ffffff' }, fill: 'check' },
  { key: 'gown-white', template: 'gown', base: { kind: 'solid', color: '#ffffff' } },
  { key: 'vest-base-check', template: 'vest', base: NAVY_CHECK },
  { key: 'trousers-fill-check', template: 'trousers', base: { kind: 'solid', color: '#ffffff' }, fill: 'check' },
  { key: 'coat-fill-check', template: 'coat', base: { kind: 'solid', color: '#ffffff' }, fill: 'check' },
]

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function createDesigns({ page, variants }: { page: Page; variants: Variant[] }) {
  return page.evaluate(async (variants) => {
    const fixtures = await import('/src/lib/image-fixtures.ts')
    const { uploadAsset } = await import('/src/lib/flp-api/assets.ts')
    const { createOwnedDesign } = await import('/src/lib/flp-api/client.ts')
    const { createEmptyCanonicalDocument } = await import('/src/lib/canonical-document.ts')

    // A 200×200 PNG: a dark bold X on a transparent ground, like his graphic.
    const size = 200
    const stride = 1 + size * 4
    const raw = new Uint8Array(stride * size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const onX = Math.abs(x - y) < 26 || Math.abs(x + y - size) < 26
        const ring = Math.abs(Math.hypot(x - 100, y - 100) - 80) < 10
        raw.set(onX ? [20, 22, 30, 255] : ring ? [200, 30, 40, 255] : [0, 0, 0, 0], y * stride + 1 + x * 4)
      }
    }
    const png = fixtures.concatBytes([
      fixtures.PNG_SIGNATURE,
      fixtures.pngHeader({ width: size, height: size }),
      fixtures.pngChunk({ type: 'IDAT', data: await fixtures.deflate({ bytes: raw }) }),
      fixtures.pngChunk({ type: 'IEND' }),
    ])
    const uploaded = await uploadAsset({ file: new Blob([png], { type: 'image/png' }) })
    if (!uploaded.ok) throw new Error(`upload failed: ${uploaded.message}`)
    const assetId = uploaded.data.assetId

    const designs: Array<{ key: string; designId: string }> = []
    for (const variant of variants) {
      const content = createEmptyCanonicalDocument({ templateId: variant.template as never })
      content.base = variant.base as typeof content.base
      for (const panel of Object.keys(content.panels)) {
        const layers: unknown[] = []
        if (variant.fill === 'check') {
          layers.push({ id: `fill-${panel}`, kind: 'fill', visible: true, opacity: 1, source: { pattern: 'check', colors: ['#f4f4f2', '#1f3a8a'] }, tile: 0.2, rotation: 0 })
        }
        if (variant.fill === 'image') {
          layers.push({ id: `fill-${panel}`, kind: 'fill', visible: true, opacity: 1, source: { assetId, aspect: 1 }, tile: 0.3, rotation: 0 })
        }
        if (variant.seamGraphic && panel === 'front') {
          // Over the wearer's left side seam (canonical x toward the wearer's left).
          layers.push({ id: 'seam-x', kind: 'image', visible: true, opacity: 1, assetId, aspect: 1, x: 0.95, y: 0.4, scale: 0.4, rotation: 0 })
        }
        ;(content.panels as Record<string, { layers: unknown[] }>)[panel]!.layers = layers
      }
      const created = await createOwnedDesign({
        request: { mutationKey: crypto.randomUUID(), title: `Print ${variant.key}`, content: content as never },
      })
      if (!created.ok) throw new Error(`create ${variant.key} failed: ${created.message}`)
      designs.push({ key: variant.key, designId: created.data.designId })
    }
    return designs
  }, variants)
}

test('print fidelity captures', async ({ page }) => {
  test.setTimeout(20 * 60_000)
  await page.setViewportSize({ width: 1366, height: 768 })
  const email = newEmail({ label: 'print' })
  emails.push(email)
  await signIn({ page, email })
  const variants = VARIANTS.filter((variant) => !ONLY || ONLY.includes(variant.key))
  const designs = await createDesigns({ page, variants })
  await mkdir(OUT, { recursive: true })

  for (const design of designs) {
    await page.goto(`/create?cloud=${design.designId}&step=design`)
    await expectSaved({ page })
    // Let the model, images and fonts land.
    await page.waitForTimeout(4_000)
    for (const preset of PRESETS) {
      await page.evaluate(async (cameraPreset) => {
        const { useEditorStore } = await import('/src/lib/editor-store.ts')
        useEditorStore.getState().setCameraPreset({ cameraPreset: cameraPreset as never })
      }, preset)
      await page.waitForTimeout(2_200)
      const canvas = page.locator('canvas[data-engine]')
      await canvas.screenshot({ path: `${OUT}/${design.key}-${preset}.png` })
    }
  }
})
