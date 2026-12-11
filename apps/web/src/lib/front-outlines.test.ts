import { describe, expect, test } from 'vitest'

import { frontOutlineOf } from './design-thumbnail'
import { FRONT_OUTLINES } from './front-outlines.gen'
import STORED from '../../public/panel-outlines.json'
import { type PanelOutlines, outlinePoints } from './panel-outlines'

const PANEL_OUTLINES = STORED as PanelOutlines
import { polygonsToTriangles } from './panel-shape'
import { TEMPLATE_IDS, resolveTemplate } from './template-manifest'

/**
 * The My Studio card draws a garment's front in its own outline (tester pass
 * 3: a new hoodie's card was a blank white rectangle). The outlines are
 * traced from each model by `scripts/build-front-outlines.mjs`; a re-baked
 * model needs them traced again.
 */

const glbTemplates = TEMPLATE_IDS.flatMap((id) =>
  Array.from({ length: 20 }, (_, index) => resolveTemplate({ id, version: index + 1 }))
    .flatMap((resolved) => (resolved.ok && resolved.manifest.geometry.kind === 'glb' && resolved.manifest.garmentId !== 'tee' ? [resolved.manifest] : [])),
)

describe('front outlines', () => {
  test.each(glbTemplates.map((manifest) => [`${manifest.id}@${manifest.version}`, manifest] as const))(
    '%s has one, traced from the model it pins',
    (_key, manifest) => {
      const polygons = frontOutlineOf({ template: { id: manifest.id, version: manifest.version } })

      expect(FRONT_OUTLINES[`${manifest.id}@${manifest.version}`]?.sha256).toBe(manifest.geometry.sha256.slice(0, 16))
      expect(polygons?.length).toBeGreaterThan(0)

      for (const polygon of polygons!) {
        expect(polygon.length).toBeGreaterThanOrEqual(6)
        expect(Math.min(...polygon)).toBeGreaterThanOrEqual(0)
        expect(Math.max(...polygon)).toBeLessThanOrEqual(1)
      }
    },
  )

  test('the tee has none: its card draws the tee outline', () => {
    for (const version of [3, 7]) {
      expect(frontOutlineOf({ template: { id: 'tee-crew-short', version } })).toBeNull()
    }
  })

  test('a stored outline reads back on its 90-step grid, every character a coordinate', () => {
    expect(outlinePoints('#~')).toEqual([0, 1])
    // The backslash is skipped: the code after it is the step before it plus one.
    expect(outlinePoints(']').map((value) => Math.round(value * 90))).toEqual([57])
    expect(outlinePoints('[').map((value) => Math.round(value * 90))).toEqual([56])
  })

  test('nothing is kept for a model the app no longer has', () => {
    const keys = new Set(glbTemplates.map((manifest) => `${manifest.id}@${manifest.version}`))
    expect(Object.keys(FRONT_OUTLINES).filter((key) => !keys.has(key))).toEqual([])
  })
})

/**
 * A sheet clips each side's colour to the garment's shape (client, red
 * dress); when the studio's model has not loaded it uses these stored
 * outlines, so every side of every model-based template, tee included,
 * needs one.
 */
const allGlbTemplates = TEMPLATE_IDS.flatMap((id) =>
  Array.from({ length: 20 }, (_, index) => resolveTemplate({ id, version: index + 1 })).flatMap((resolved) =>
    resolved.ok && resolved.manifest.geometry.kind === 'glb' && resolved.manifest.regions.front ? [resolved.manifest] : [],
  ),
)

describe('panel outlines', () => {
  test.each(allGlbTemplates.map((manifest) => [`${manifest.id}@${manifest.version}`, manifest] as const))(
    '%s keeps every side, traced from the model it pins',
    (key, manifest) => {
      const entry = PANEL_OUTLINES[key]

      expect(entry?.model).toBe(manifest.geometry.file)
      expect(entry?.sha256).toBe(manifest.geometry.sha256.slice(0, 16))

      for (const region of Object.values(manifest.regions)) {
        const polygons = entry!.panels[region.renderPanel]
        expect(polygons?.length, region.renderPanel).toBeGreaterThan(0)
        const triangles = polygonsToTriangles(polygons!.map(outlinePoints))
        expect(triangles.length).toBeGreaterThanOrEqual(6)
        expect(Math.min(...triangles)).toBeGreaterThanOrEqual(0)
        expect(Math.max(...triangles)).toBeLessThanOrEqual(1)
      }
    },
  )

  test('a stored outline reads back on its 90-step grid, every character a coordinate', () => {
    expect(outlinePoints('#~')).toEqual([0, 1])
    // The backslash is skipped: the code after it is the step before it plus one.
    expect(outlinePoints(']').map((value) => Math.round(value * 90))).toEqual([57])
    expect(outlinePoints('[').map((value) => Math.round(value * 90))).toEqual([56])
  })

  test('nothing is kept for a model the app no longer has', () => {
    const keys = new Set(allGlbTemplates.map((manifest) => `${manifest.id}@${manifest.version}`))
    expect(Object.keys(PANEL_OUTLINES).filter((key) => !keys.has(key))).toEqual([])
  })

  test('a stored outline fills as triangles covering its own area', () => {
    const square = [0.1, 0.1, 0.9, 0.1, 0.9, 0.9, 0.1, 0.9]
    const triangles = polygonsToTriangles([square])
    let area = 0

    for (let at = 0; at + 5 < triangles.length; at += 6) {
      const [ax, ay, bx, by, cx, cy] = triangles.slice(at, at + 6) as [number, number, number, number, number, number]
      area += Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2
    }

    // Rounded at the corners, as the studio's own outline is.
    expect(area).toBeGreaterThan(0.5)
    expect(area).toBeLessThan(0.64)
    expect(polygonsToTriangles([[0, 0, 1, 1]])).toEqual([])
  })
})
