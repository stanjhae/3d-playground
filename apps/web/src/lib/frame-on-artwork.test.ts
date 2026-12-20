import { describe, expect, test } from 'vitest'

import { type DesignDocument, createEmptyDocument } from './design-document'
import { type PlaceableLayer, hitPlaceableLayer, layerCornerPoints } from './layer-hit'
import { type AtlasBuffer, rasterizeLayers } from './paint-atlas'
import { atlasSourceRect } from './panel-uv'
import { currentTemplateFor } from './template-manifest'

/**
 * The selection frame and a press lie on the artwork as the painter draws
 * it. A turned item's frame leaned the other way (20 Dec): each was tested
 * against its own idea of which way a rotation runs, never against the art.
 */

const SRC = 'data:image/png;base64,abc'
const SIZE = 1024
/** A solid bar, four times as wide as tall, so its turn can be measured. */
const bar: AtlasBuffer = { width: 64, height: 16, pixels: new Uint8ClampedArray(64 * 16 * 4).fill(255) }
const regions = Object.values(currentTemplateFor({ templateId: 'tee-crew-short' }).regions)
const panelUv = Object.fromEntries(regions.map((region) => [region.renderPanel, { ...region.uv }])) as DesignDocument['panelUv']

function drawn({ layer }: { layer: PlaceableLayer }) {
  const document = { ...createEmptyDocument({ garmentId: 'tee' }), panelUv }
  document.layers = [layer]
  const buffer = rasterizeLayers({ document, width: SIZE, height: SIZE, images: { [SRC]: bar } })
  const rect = atlasSourceRect({ panel: layer.panel, width: SIZE, height: SIZE, rects: panelUv })
  const pixels: { x: number; y: number }[] = []

  for (let y = Math.ceil(rect.sourceY); y < rect.sourceY + rect.sourceHeight; y += 1) {
    for (let x = Math.ceil(rect.sourceX); x < rect.sourceX + rect.sourceWidth; x += 1) {
      if (buffer.pixels[(y * SIZE + x) * 4 + 3]! > 0) {
        pixels.push({ x: (x + 0.5 - rect.sourceX) / rect.sourceWidth, y: 1 - (y + 0.5 - rect.sourceY) / rect.sourceHeight })
      }
    }
  }

  return { document, pixels }
}

/** The turn of the pixels' main axis, clockwise degrees on screen, with the panel in its true shape. */
function leanOf({ pixels, aspect }: { pixels: { x: number; y: number }[]; aspect: number }) {
  const middle = { x: pixels.reduce((sum, at) => sum + at.x, 0) / pixels.length, y: pixels.reduce((sum, at) => sum + at.y, 0) / pixels.length }
  let [xx, yy, xy] = [0, 0, 0]

  for (const at of pixels) {
    const x = (at.x - middle.x) * aspect
    const y = middle.y - at.y
    xx += x * x
    yy += y * y
    xy += x * y
  }

  return (Math.atan2(2 * xy, xx - yy) * 90) / Math.PI
}

describe.each(regions.map((region) => region.renderPanel))('the frame on the %s', (panel) => {
  const region = regions.find((entry) => entry.renderPanel === panel)!
  const aspect = region.surface!.panelAspect

  test.each([0, 20, 45, 70, -30])('leans as the artwork at %s°, flipped or not', (degrees) => {
    for (const flip of [{}, { flipX: true }, { flipY: true }, { flipX: true, flipY: true }] as const) {
      const layer = {
        id: 'bar', kind: 'graphic', src: SRC, panel, x: 0.5, y: 0.5, scale: 0.12, aspect: 4, opacity: 1, visible: true,
        rotation: (degrees * Math.PI) / 180, surface: { ...region.surface, uv: { ...region.uv } }, ...flip,
      } as unknown as PlaceableLayer
      const { document, pixels } = drawn({ layer })
      expect(pixels.length).toBeGreaterThan(200)

      // Clockwise on screen, as the design says (`canonical-document.ts`).
      const art = leanOf({ pixels, aspect })
      expect(art).toBeCloseTo(degrees, -0.5)

      const [left, right] = layerCornerPoints({ layer })
      const frame = (Math.atan2(left.y - right.y, (right.x - left.x) * aspect) * 180) / Math.PI
      expect(Math.abs(frame - art)).toBeLessThan(2)

      // A press anywhere on the art takes it.
      const missed = pixels.filter((at) => hitPlaceableLayer({ document, panel, ...at })?.id !== 'bar').length
      expect(missed / pixels.length).toBeLessThan(0.02)
    }
  })
})
