import { type CanonicalDocument, type CanonicalPanelId, panelIdsOf } from './canonical-document'
import type { DesignLayer, GraphicLayer, PanelId, TextLayer } from './design-document'
import { layerBox, panelTrueAspect } from './layer-hit'
import { renderPanel, rendersMirrored, toRenderDocument } from './render-projection'

/**
 * The part of a panel that faces the viewer (beta, Dec 2026). From the
 * tee's `@6` its front and back wrap round the body to the side seams, so
 * a panel share is not what a picture shows: a wide word ("BOLD" across
 * the chest) at the panel's middle ran round the sides and under the arms,
 * and on `@6`/`@7` the panel's middle is 6 cm to the wearer's right of the
 * body's, so it ran further round one side than the other.
 *
 * New words and starters are placed on the face (`editor-store.ts`), and a
 * saved design is fitted to it when opened in the studio or shown on the
 * share page and its card (`fitDocumentToPrintFaces`). Editing stays free:
 * a word made wider than the face on purpose stays as wide in the studio.
 *
 * Each face is a band of render-panel x (the atlas's, so the back as seen
 * from behind), centred on the body's centre line and as wide as the cloth
 * there turns less than 60° from the panel's view, at chest height, on the
 * narrower side. Measured, not tuned: `print-face.test.ts` measures every
 * listed model again and checks these. Unlisted panels (sleeves, models
 * whose panels are already flat to the view) have no face and are drawn
 * as placed.
 */
export type PrintFace = { x0: number; x1: number }

export const PRINT_FACES: Readonly<Record<string, Partial<Record<PanelId, PrintFace>>>> = Object.freeze({
  // A planar print from the front: only its edges turn away.
  'tee-crew-short@4': { front: { x0: 0.243, x1: 0.85 }, back: { x0: 0, x1: 0.945 } },
  'tee-crew-short@5': { front: { x0: 0.243, x1: 0.85 }, back: { x0: 0, x1: 0.945 } },
  // Wrapped round the body to the side seams.
  'tee-crew-short@6': { front: { x0: 0.376, x1: 0.825 }, back: { x0: 0.25, x1: 0.821 } },
  'tee-crew-short@7': { front: { x0: 0.376, x1: 0.825 }, back: { x0: 0.25, x1: 0.821 } },
})

/** The face of a render panel on a design's pinned template, if it has one. */
export function printFace({
  template,
  panel,
}: {
  template?: { id: string; version: number }
  panel: PanelId
}): PrintFace | undefined {
  return template ? PRINT_FACES[`${template.id}@${template.version}`]?.[panel] : undefined
}

/** The middle of a face, to the percent the studio's fields show: the body's centre line, where a word placed for you starts. */
export function faceMiddle({ face }: { face: PrintFace }) {
  return Math.round(((face.x0 + face.x1) / 2) * 100) / 100
}

/**
 * Where a share across the front (0 its left edge, 1 its right, as a starter
 * layout names it) lands on a panel with a face: the same share across the
 * face, so a layout's centre is the body's centre line.
 */
export function acrossFace({ x, face }: { x: number; face?: PrintFace }) {
  return face ? face.x0 + x * (face.x1 - face.x0) : x
}

/** How wide a layer reaches across its panel, in panel shares, turned as drawn. */
export function layerReach({ layer, measure = false }: { layer: GraphicLayer | TextLayer; measure?: boolean }) {
  // Estimated by default, so a look already published never refits; a new placement measures (`fitToPrintFace`).
  const box = layerBox({ layer, measure })
  // The box turns on the cloth, where a panel share up is 1 / aspect of one across.
  return Math.abs(box.width * Math.cos(layer.rotation)) + Math.abs((box.height * Math.sin(layer.rotation)) / panelTrueAspect({ layer }))
}

type Placed = GraphicLayer | TextLayer

/** Where a set of layers reaches across their panel, and the middle of their positions up it. */
function extentOf({ layers, measure = false }: { layers: readonly Placed[]; measure?: boolean }) {
  const reaches = layers.map((layer) => ({ layer, half: layerReach({ layer, measure }) / 2 }))
  return {
    left: Math.min(...reaches.map(({ layer, half }) => layer.x - half)),
    right: Math.max(...reaches.map(({ layer, half }) => layer.x + half)),
    middleY: (Math.min(...layers.map((layer) => layer.y)) + Math.max(...layers.map((layer) => layer.y))) / 2,
  }
}

/** The layers made `fit` times smaller about a point, as one piece (positions and sizes alike). */
function shrunk<T extends Placed>({ layers, fit, x, y }: { layers: readonly T[]; fit: number; x: number; y: number }): T[] {
  return layers.map((layer) =>
    fit === 1
      ? layer
      : {
          ...layer,
          x: x + (layer.x - x) * fit,
          y: y + (layer.y - y) * fit,
          scale: layer.scale * fit,
          ...(layer.scaleY === undefined ? {} : { scaleY: layer.scaleY * fit }),
        },
  )
}

/**
 * Words and images kept to their panel's face, as one piece (a group, or a
 * single layer): when they run past an edge they are made smaller, if wider
 * than the face, and moved in until they fit. Only a piece centred on the
 * face is fitted; one placed out on a side is meant to be there and is left
 * alone, as is one already inside (the same layers come back).
 */
export function fitToPrintFace<T extends Placed>({
  layers,
  face,
  measure = false,
}: {
  layers: readonly T[]
  face?: PrintFace
  /** Measure words' glyphs: true for a word being placed now (8 Dec: "MAGNIFICENT" ran off a gown's front). */
  measure?: boolean
}): readonly T[] {
  // Older templates draw in atlas proportions: no surface, no face.
  if (!face || layers.length === 0 || layers.some((layer) => !layer.surface)) {
    return layers
  }

  const start = extentOf({ layers, measure })
  const middle = (start.left + start.right) / 2

  if (middle < face.x0 || middle > face.x1) {
    return layers
  }

  const span = face.x1 - face.x0
  let fit = 1

  // Reach is near-linear in scale; a second pass settles the minimum sizes.
  for (let pass = 0; pass < 2; pass += 1) {
    const { left, right } = extentOf({ layers: shrunk({ layers, fit, x: middle, y: start.middleY }), measure })

    if (right - left <= span + 1e-9) {
      break
    }

    fit *= span / (right - left)
  }

  const fitted = shrunk({ layers, fit, x: middle, y: start.middleY })
  const { left, right } = extentOf({ layers: fitted, measure })
  const shift =
    right - left >= span ? (face.x0 + face.x1) / 2 - (left + right) / 2 : left < face.x0 ? face.x0 - left : right > face.x1 ? face.x1 - right : 0

  if (fit === 1 && shift === 0) {
    return layers
  }

  return fitted.map((layer) => ({ ...layer, x: layer.x + shift }))
}

/**
 * A panel's layers with its words and images fitted to its face: each group
 * as one piece, each other one alone. Everything else, and the order, stay.
 */
export function fitPanelToPrintFace({ layers, face }: { layers: readonly DesignLayer[]; face?: PrintFace }): DesignLayer[] {
  if (!face) {
    return [...layers]
  }

  const pieces = new Map<string, number[]>()

  layers.forEach((layer, index) => {
    if (layer.kind === 'text' || layer.kind === 'graphic') {
      const key = layer.group ? `group:${layer.group}` : `layer:${index}`
      pieces.set(key, [...(pieces.get(key) ?? []), index])
    }
  })

  const out = [...layers]

  for (const indices of pieces.values()) {
    const fitted = fitToPrintFace({ layers: indices.map((index) => layers[index] as Placed), face })
    indices.forEach((index, at) => {
      out[index] = fitted[at]!
    })
  }

  return out
}

/**
 * A saved design with its words and images fitted to each panel's face, so
 * one made before faces existed shows on the front of the shirt. Returns the
 * same document when nothing moves. Only placement changes (x, y, scale), in
 * canonical space: a mirrored panel's render x is turned back.
 */
export function fitDocumentToPrintFaces({ document }: { document: CanonicalDocument }): CanonicalDocument {
  const panels = panelIdsOf({ document }).filter((panel) =>
    printFace({ template: document.template, panel: renderPanel({ panel, template: document.template }) }),
  )

  if (panels.length === 0) {
    return document
  }

  const drawn = toRenderDocument({ document }).document.layers
  const moved = new Map<string, Placed>()

  for (const panel of panels) {
    const render = renderPanel({ panel, template: document.template })
    const layers = drawn.filter((layer) => 'panel' in layer && layer.panel === render)

    fitPanelToPrintFace({ layers, face: printFace({ template: document.template, panel: render }) }).forEach((layer, index) => {
      if (layer !== layers[index] && (layer.kind === 'text' || layer.kind === 'graphic')) {
        moved.set(layer.id, layer)
      }
    })
  }

  if (moved.size === 0) {
    return document
  }

  const next = structuredClone(document)

  for (const panel of panels as CanonicalPanelId[]) {
    const mirrored = rendersMirrored({ template: document.template, panel })

    for (const layer of next.panels[panel]?.layers ?? []) {
      const fitted = moved.get(layer.id)

      if (!fitted || (layer.kind !== 'text' && layer.kind !== 'image')) {
        continue
      }

      layer.x = mirrored ? 1 - fitted.x : fitted.x
      layer.y = fitted.y
      layer.scale = fitted.scale

      if (layer.scaleY !== undefined && fitted.scaleY !== undefined) {
        layer.scaleY = fitted.scaleY
      }
    }
  }

  return next
}
