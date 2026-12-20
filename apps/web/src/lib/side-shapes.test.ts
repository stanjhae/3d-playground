import { afterEach, describe, expect, test, vi } from 'vitest'

import STORED from '../../public/panel-outlines.json'
import { createEmptyCanonicalDocument } from './canonical-document'
import type { DesignDocument, PanelId, PatternRender } from './design-document'
import { garmentPanels } from './garments'
import type { PanelOutlines } from './panel-outlines'
import { type PanelShapes, panelTriangles, usePanelShapes } from './panel-shape'
import { DEFAULT_PANEL_UV } from './panel-uv'
import { patternPrintUv } from './pattern/pattern-scene'
import { patternSideShapes } from './pattern/pattern-side-shapes'
import { applyPatternOps } from './pattern/pattern-ops'
import { expandPieces } from './pattern/mirror'
import { flattenOutline } from './pattern/bezier'
import { PATTERN_TEMPLATE_KEYS, patternPresetFor, patternPresetsFor, patternTemplateFor } from './pattern/templates'
import { triangulatePiece } from './pattern/triangulate'
import type { CanonicalPattern } from './pattern/pattern-document'
import { toRenderDocument } from './render-projection'
import { houseSideShapes, ensureSideShapes, sideShapeKey, sideShapeOf, storedSideShapes } from './side-shapes'
import { SKETCH_EXAMPLES } from './sketch/examples'
import { interpretSketch } from './sketch/interpret'
import { createClothingMesh } from './tee-geometry'
import { TEMPLATE_IDS, resolveTemplate } from './template-manifest'

const OUTLINES = STORED as PanelOutlines

/** Every version of every template saved designs may open on. */
const VERSIONS = TEMPLATE_IDS.flatMap((id) =>
  Array.from({ length: 30 }, (_, index) => resolveTemplate({ id, version: index + 1 })).flatMap((resolved) => (resolved.ok ? [resolved.manifest] : [])),
)

function renderDocument({ id, version, pattern }: { id: string; version: number; pattern?: CanonicalPattern }): DesignDocument {
  return toRenderDocument({ document: { ...createEmptyCanonicalDocument({ templateId: id, version }), ...(pattern ? { pattern } : {}) }, assetSources: {} }).document
}

/** The shapes the studio finds for a document without its model loaded, as `ensureSideShapes` picks them. */
function shapesFor(document: DesignDocument): PanelShapes {
  if (document.pattern) {
    return patternSideShapes({ render: document.pattern })
  }

  return document.modelSrc ? (storedSideShapes({ outlines: OUTLINES, modelSrc: document.modelSrc }) ?? {}) : houseSideShapes()
}

const CELLS = 80

/** Which cells of a grid over the side its shape covers, sampled at their centres. */
function cover(triangles: readonly number[]): boolean[] {
  const cells = Array.from({ length: CELLS * CELLS }, () => false)

  for (let t = 0; t + 5 < triangles.length; t += 6) {
    const [ax, ay, bx, by, cx, cy] = triangles.slice(t, t + 6) as [number, number, number, number, number, number]
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)

    if (Math.abs(area) < 1e-12) {
      continue
    }

    for (let row = Math.max(0, Math.floor(Math.min(ay, by, cy) * CELLS)); row < Math.min(CELLS, Math.ceil(Math.max(ay, by, cy) * CELLS)); row += 1) {
      for (let column = Math.max(0, Math.floor(Math.min(ax, bx, cx) * CELLS)); column < Math.min(CELLS, Math.ceil(Math.max(ax, bx, cx) * CELLS)); column += 1) {
        const x = (column + 0.5) / CELLS
        const y = (row + 0.5) / CELLS
        const u = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area
        const v = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area

        if (u >= -1e-9 && v >= -1e-9 && 1 - u - v >= -1e-9) {
          cells[row * CELLS + column] = true
        }
      }
    }
  }

  return cells
}

const share = (cells: readonly boolean[]) => cells.filter(Boolean).length / cells.length

/** The sides of `document` the flat view shows that have no outline, or one that is the whole rectangle. */
function bareSides(document: DesignDocument): string[] {
  const shapes = shapesFor(document)
  const sides = new Set<PanelId>([...garmentPanels({ garmentId: document.garmentId }).map((panel) => panel.id), ...Object.keys(document.panelUv ?? {})])

  return [...sides].flatMap((panel) => {
    const triangles = shapes[panel]

    if (!triangles || triangles.length < 6) {
      return [`${panel}: no outline`]
    }

    const covered = share(cover(triangles))
    return covered < 0.05 ? [`${panel}: an outline of nothing`] : covered > 0.99 ? [`${panel}: a bare rectangle`] : []
  })
}

/**
 * Every side the flat view can show is drawn in its garment's own shape
 * (client, 19 Dec: "a rectangle is no basis for placing a design"). This
 * walks every garment, version and way of making one, so a new garment
 * can't ship with a rectangle: trace it with `scripts/build-front-outlines.mjs`.
 */
describe('no side is a bare rectangle', () => {
  const models = VERSIONS.filter((manifest) => manifest.geometry.kind === 'glb')

  test('the walk covers every template', () => {
    expect(new Set(models.map((manifest) => manifest.id))).toEqual(new Set(TEMPLATE_IDS))
  })

  test.each(models.map((manifest) => [`${manifest.id}@${manifest.version}`, manifest] as const))('%s, as its model', (_key, { id, version }) => {
    expect(bareSides(renderDocument({ id, version }))).toEqual([])
  })

  test.each([...PATTERN_TEMPLATE_KEYS])('%s, in Pattern mode, and each of its starting patterns', (key) => {
    const [id, at] = key.split('@') as [string, string]
    const version = Number(at)
    const ref = { templateId: id, templateVersion: version }
    const patterns = [patternTemplateFor(ref)!, ...patternPresetsFor(ref).map((preset) => patternPresetFor({ ...ref, preset: preset.id })!)]

    for (const { pattern } of patterns) {
      expect(bareSides(renderDocument({ id, version, pattern }))).toEqual([])
    }
  })

  test.each(SKETCH_EXAMPLES.map((example) => [example.label, example] as const))('a sketched garment: %s', (_label, { sketch }) => {
    const made = interpretSketch({ sketch })
    expect(made.ok).toBe(true)

    if (made.ok) {
      expect(bareSides(renderDocument({ ...made.template, pattern: made.pattern }))).toEqual([])
    }
  })

  /**
   * The exception, and it is true to the garment: the first, code-built tee
   * (older saved designs only) is a tube whose cloth fills each side's
   * rectangle edge to edge. Read from its mesh, so this fails if that changes.
   */
  test('the code-built tee really does print edge to edge', () => {
    const built = VERSIONS.filter((manifest) => manifest.geometry.kind === 'procedural')
    expect(built.map((manifest) => `${manifest.id}@${manifest.version}`)).toEqual(['tee-crew-short@1', 'tee-crew-short@2', 'tee-crew-short@3'])
    const printed: PanelShapes = {}

    createClothingMesh().traverse((object) => {
      const mesh = object as unknown as { isMesh?: boolean; userData: { printable?: boolean }; geometry: import('three').BufferGeometry }

      if (!mesh.isMesh || mesh.userData.printable === false) {
        return
      }

      for (const [panel, rect] of Object.entries(DEFAULT_PANEL_UV)) {
        const triangles = panelTriangles({ uvs: mesh.geometry.getAttribute('uv').array, index: mesh.geometry.getIndex()?.array ?? null, rect })
        printed[panel] = [...(printed[panel] ?? []), ...triangles]
      }
    })

    for (const [panel, triangles] of Object.entries(houseSideShapes())) {
      expect(share(cover(triangles!))).toBe(1)
      expect(share(cover(printed[panel]!))).toBeGreaterThan(0.98)
    }
  })
})

describe('a pattern’s side shapes', () => {
  const tee = { templateId: 'tee-crew-short', templateVersion: 7 }

  function renderOf(pattern: CanonicalPattern): PatternRender {
    return renderDocument({ id: pattern.basis.templateId, version: pattern.basis.templateVersion, pattern }).pattern!
  }

  /** What prints: the pieces meshed as the drape meshes them, through the print UVs the 3D garment uses. */
  function printedShapes({ render, panelUv }: { render: PatternRender; panelUv: NonNullable<DesignDocument['panelUv']> }) {
    const flat: number[] = []
    const pieceOf: number[] = []
    const indices: number[] = []
    const pieces = expandPieces({ pattern: render.pattern })

    pieces.forEach((piece, at) => {
      const fine = (outline: typeof piece.outline) => {
        const { points } = flattenOutline({ outline })
        return points.flatMap(([x0, y0], index) => {
          const [x1, y1] = points[(index + 1) % points.length]!
          const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 12))
          return Array.from({ length: steps }, (_, step) => [x0 + ((x1 - x0) * step) / steps, y0 + ((y1 - y0) * step) / steps] as [number, number])
        })
      }
      const mesh = triangulatePiece({ outline: fine(piece.outline), holes: (piece.holes ?? []).map(fine), spacing: 12 })
      const base = pieceOf.length

      for (const [x, y] of mesh.points) {
        flat.push(x, y)
        pieceOf.push(at)
      }

      indices.push(...Array.from(mesh.triangles, (index) => index + base))
    })

    const uvs = patternPrintUv({ mesh: { flat: Float32Array.from(flat), pieceOf: Uint16Array.from(pieceOf), pieceIds: pieces.map((piece) => piece.id) }, render, panelUv })
    return Object.fromEntries(Object.entries(panelUv).map(([panel, rect]) => [panel, panelTriangles({ uvs, index: indices, rect: grown(rect) })]))
  }

  /** A hair's room, for UVs stored as 32-bit floats. */
  const grown = (rect: { u0: number; v0: number; u1: number; v1: number }) => ({ u0: rect.u0 - 1e-6, v0: rect.v0 - 1e-6, u1: rect.u1 + 1e-6, v1: rect.v1 + 1e-6 })

  function differ(a: readonly boolean[], b: readonly boolean[]) {
    return a.filter((value, index) => value !== b[index]).length / a.length
  }

  test.each([...PATTERN_TEMPLATE_KEYS])('%s: the shape drawn is the shape that prints, on every side', (key) => {
    const [id, at] = key.split('@') as [string, string]
    const document = renderDocument({ id, version: Number(at), pattern: patternTemplateFor({ templateId: id, templateVersion: Number(at) })!.pattern })
    const drawn = patternSideShapes({ render: document.pattern! })
    const printed = printedShapes({ render: document.pattern!, panelUv: document.panelUv! })

    for (const panel of Object.keys(document.panelUv!)) {
      expect(differ(cover(drawn[panel]!), cover(printed[panel]!)), panel).toBeLessThan(0.02)
    }
  })

  test('a cut-out is off the garment', () => {
    const { pattern } = patternTemplateFor(tee)!
    const cut = applyPatternOps({ pattern, ops: [{ op: 'cutout', piece: 'front', shape: 'circle', dx: 0, dy: 0, wMm: 120, hMm: 120 }] })
    expect(cut.ok).toBe(true)

    if (cut.ok) {
      const whole = share(cover(patternSideShapes({ render: renderOf(pattern) }).front!))
      const holed = share(cover(patternSideShapes({ render: renderOf(cut.pattern) }).front!))
      const circle = (Math.PI * 60 ** 2) / (470 * 693.5)
      expect(whole - holed).toBeGreaterThan(circle * 0.8)
      expect(whole - holed).toBeLessThan(circle * 1.2)
    }
  })

  test('stays inside the side, every triangle winding one way', () => {
    for (const triangles of Object.values(patternSideShapes({ render: renderOf(patternTemplateFor(tee)!.pattern) }))) {
      expect(Math.min(...triangles!)).toBeGreaterThanOrEqual(0)
      expect(Math.max(...triangles!)).toBeLessThanOrEqual(1)

      for (let t = 0; t < triangles!.length; t += 6) {
        const [ax, ay, bx, by, cx, cy] = triangles!.slice(t, t + 6) as [number, number, number, number, number, number]
        expect((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)).toBeGreaterThan(0)
      }
    }
  })

  test('a side no piece prints on has no shape', () => {
    const { pattern } = patternTemplateFor(tee)!
    const render = renderOf({ ...pattern, pieces: pattern.pieces.filter((piece) => piece.panel === 'front' || piece.panel === 'back') })
    expect(Object.keys(patternSideShapes({ render })).sort()).toEqual(['back', 'front'])
  })
})

describe('finding and keeping shapes', () => {
  afterEach(() => {
    usePanelShapes.setState({ entries: {}, failed: null })
    vi.unstubAllGlobals()
  })

  const model = renderDocument({ id: 'bomber', version: 1 })
  const src = sideShapeKey({ document: model })
  const stateOf = (panel: string) => {
    const { entries, failed } = usePanelShapes.getState()
    return sideShapeOf({ src, entry: entries[src], failed: failed === src, panel }).state
  }

  test('pending, then missing when offline, then shaped once back, then the traced one wins', async () => {
    expect(stateOf('front')).toBe('pending')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    await ensureSideShapes({ document: model })
    expect(stateOf('front')).toBe('missing')

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => OUTLINES }))
    await ensureSideShapes({ document: model })
    expect(stateOf('front')).toBe('shaped')
    expect(stateOf('nowhere')).toBe('empty')

    const traced = { front: [0, 0, 1, 0, 0.5, 1] }
    usePanelShapes.getState().setShapes({ src, shapes: traced, source: 'traced' })
    usePanelShapes.getState().setShapes({ src, shapes: { front: [] }, source: 'stored' })
    expect(usePanelShapes.getState().entries[src]).toEqual({ shapes: traced, source: 'traced' })
  })

  test('a pattern has its own shapes, new at each change and the same for the same pieces', () => {
    const { pattern } = patternTemplateFor({ templateId: 'bomber', templateVersion: 1 })!
    const key = (value: CanonicalPattern) => sideShapeKey({ document: renderDocument({ id: 'bomber', version: 1, pattern: value }) })
    expect(key(pattern)).not.toBe(src)
    expect(key(structuredClone(pattern))).toBe(key(pattern))
    const moved = structuredClone(pattern)
    moved.pieces[0]!.panelOrigin = [moved.pieces[0]!.panelOrigin[0] + 5, moved.pieces[0]!.panelOrigin[1]]
    expect(key(moved)).not.toBe(key(pattern))
  })

  test('a pattern being reshaped does not keep every step', () => {
    for (let step = 0; step < 30; step += 1) {
      usePanelShapes.getState().setShapes({ src: `pattern:${step}`, shapes: {}, source: 'pattern' })
    }

    expect(Object.keys(usePanelShapes.getState().entries)).toHaveLength(8)
    expect(usePanelShapes.getState().entries['pattern:29']).toBeDefined()
  })
})
