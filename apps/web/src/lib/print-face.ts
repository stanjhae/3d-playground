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
  // @7's model and print UVs, its sleeves phased from the body.
  'tee-crew-short@8': { front: { x0: 0.376, x1: 0.825 }, back: { x0: 0.25, x1: 0.821 } },
  // Wrapped too (client, overall dress photo). At chest height the front is the bib.
  'overall@2': { front: { x0: 0.351, x1: 0.65 }, back: { x0: 0.325, x1: 0.687 } },
  'slip@2': { front: { x0: 0.198, x1: 0.8 }, back: { x0: 0.25, x1: 0.751 } },
  'gown@2': { front: { x0: 0.206, x1: 0.8 }, back: { x0: 0.21, x1: 0.8 } },
  // The zip jacket @2, wrapped round the body (client, 19 Dec).
  'coat@2': { front: { x0: 0.3, x1: 0.724 }, back: { x0: 0.25, x1: 0.739 } },
  // Wrapped round the body (client, 19 Dec).
  'tailored@2': { front: { x0: 0.225, x1: 0.821 }, back: { x0: 0.25, x1: 0.714 } },
  'mixed@2': { front: { x0: 0.175, x1: 0.797 }, back: { x0: 0.25, x1: 0.736 } },
  // The hoodie @2, wrapped round the body (client, 19 Dec).
  'hoodie@2': { front: { x0: 0.25, x1: 0.731 }, back: { x0: 0.25, x1: 0.711 } },
  'suit@2': { front: { x0: 0.283, x1: 0.8 }, back: { x0: 0.223, x1: 0.65 } },
  // The bomber from a download, wrapped the same way.
  'bomber@1': { front: { x0: 0.1, x1: 0.918 }, back: { x0: 0.307, x1: 0.825 } },
})

/**
 * Where a print placed for you sits up a panel, in render-panel y (0 the
 * hem, 1 the top), and the band it is kept inside (beginner audit, 10 Dec:
 * every word and graphic landed on the belly, at y 0.38 or 0.48, nothing
 * like a real tee or a Printful mockup).
 *
 * - Front: the chest, and the back the upper back: centred 1.38 m up the
 *   figure (about 17 cm under a tee's collar, a quarter of the way down its
 *   front), or 15 cm under the collar where a neckline is lower than that
 *   (a slip, a V-neck vest, a dress).
 * - Sleeves and hood sides: their middle.
 * - `top` and `bottom`: 4 cm inside the collar and hem on the body's centre
 *   line (3% of a sleeve's or hood's length inside its ends): a print placed
 *   for you never starts across the collar or off the hem.
 *
 * Measured, not tuned: `print-face.test.ts` measures every listed model
 * again and checks these. Unlisted (trousers, the procedural tee, concept
 * garments): placed as before.
 */
export type PrintSpot = { y: number; top: number; bottom: number }

const SLEEVES = { right: { y: 0.5, top: 0.97, bottom: 0.03 }, left: { y: 0.5, top: 0.97, bottom: 0.03 } }
const TEE_BODY = { front: { y: 0.69, top: 0.87, bottom: 0.08 }, back: { y: 0.69, top: 0.94, bottom: 0.06 } }

export const PRINT_SPOTS: Readonly<Record<string, Partial<Record<PanelId, PrintSpot>>>> = Object.freeze({
  'tee-crew-short@4': { ...TEE_BODY, ...SLEEVES },
  'tee-crew-short@5': { ...TEE_BODY, ...SLEEVES },
  'tee-crew-short@6': { ...TEE_BODY, ...SLEEVES },
  // @7's right sleeve prints all round, so its cloth stops short of the panel's ends.
  'tee-crew-short@7': { ...TEE_BODY, ...SLEEVES, right: { y: 0.5, top: 0.94, bottom: 0.07 } },
  'tee-crew-short@8': { ...TEE_BODY, ...SLEEVES, right: { y: 0.5, top: 0.94, bottom: 0.07 } },
  'hoodie@1': {
    front: { y: 0.67, top: 0.86, bottom: 0.08 },
    back: { y: 0.65, top: 0.94, bottom: 0.07 },
    ...SLEEVES,
    'hood-left': { y: 0.5, top: 0.96, bottom: 0.03 },
    'hood-right': { y: 0.5, top: 0.96, bottom: 0.03 },
  },
  'hoodie@2': {
    front: { y: 0.667, top: 0.888, bottom: 0.062 },
    back: { y: 0.644, top: 0.962, bottom: 0.063 },
    right: { y: 0.5, top: 0.97, bottom: 0.03 },
    left: { y: 0.5, top: 0.956, bottom: 0.044 },
    'hood-left': { y: 0.5, top: 0.967, bottom: 0.03 },
    'hood-right': { y: 0.5, top: 0.967, bottom: 0.03 },
  },
  'mixed@1': { front: { y: 0.8, top: 0.97, bottom: 0.03 }, back: { y: 0.8, top: 0.97, bottom: 0.04 }, ...SLEEVES },
  'mixed@2': {
    front: { y: 0.776, top: 0.857, bottom: 0.033 },
    back: { y: 0.805, top: 0.974, bottom: 0.062 },
    right: { y: 0.501, top: 0.97, bottom: 0.031 },
    left: { y: 0.5, top: 0.965, bottom: 0.034 },
  },
  'slip@1': { front: { y: 0.78, top: 0.86, bottom: 0.03 }, back: { y: 0.78, top: 0.86, bottom: 0.03 } },
  'slip@2': { front: { y: 0.762, top: 0.844, bottom: 0.029 }, back: { y: 0.782, top: 0.861, bottom: 0.029 } },
  'coat@1': { front: { y: 0.64, top: 0.94, bottom: 0.1 }, back: { y: 0.64, top: 0.94, bottom: 0.11 }, ...SLEEVES },
  // Wrapped (client, 19 Dec): the left sleeve, phased from the body, stops a little short of its panel's ends.
  'coat@2': {
    front: { y: 0.633, top: 0.887, bottom: 0.063 },
    back: { y: 0.611, top: 0.941, bottom: 0.083 },
    right: { y: 0.5, top: 0.97, bottom: 0.03 },
    left: { y: 0.506, top: 0.954, bottom: 0.059 },
  },
  'overall@1': { front: { y: 0.74, top: 0.88, bottom: 0.04 }, back: { y: 0.74, top: 0.88, bottom: 0.04 } },
  'overall@2': { front: { y: 0.709, top: 0.811, bottom: 0.042 }, back: { y: 0.745, top: 0.878, bottom: 0.04 } },
  'gown@1': { front: { y: 0.84, top: 0.94, bottom: 0.02 }, back: { y: 0.83, top: 0.94, bottom: 0.02 } },
  // Wrapped, the back no longer prints the bodice's inside through the keyhole: its spot is just under it.
  'gown@2': { front: { y: 0.84, top: 0.94, bottom: 0.025 }, back: { y: 0.795, top: 0.91, bottom: 0.024 } },
  'suit@1': { front: { y: 0.74, top: 0.96, bottom: 0.04 }, back: { y: 0.74, top: 0.96, bottom: 0.04 }, ...SLEEVES },
  'suit@2': {
    front: { y: 0.746, top: 0.974, bottom: 0.043 },
    back: { y: 0.742, top: 0.962, bottom: 0.045 },
    right: { y: 0.508, top: 0.929, bottom: 0.087 },
    left: { y: 0.5, top: 0.97, bottom: 0.03 },
  },
  'tailored@1': { front: { y: 0.82, top: 0.97, bottom: 0.26 }, back: { y: 0.83, top: 0.97, bottom: 0.26 }, ...SLEEVES },
  'tailored@2': {
    front: { y: 0.828, top: 0.947, bottom: 0.263 },
    back: { y: 0.825, top: 0.975, bottom: 0.258 },
    right: { y: 0.503, top: 0.97, bottom: 0.036 },
    left: { y: 0.494, top: 0.959, bottom: 0.03 },
  },
  'vest@1': { front: { y: 0.45, top: 0.57, bottom: 0.16 }, back: { y: 0.66, top: 0.8, bottom: 0.17 } },
  'crop@1': {
    front: { y: 0.48, top: 0.66, bottom: 0.2 },
    back: { y: 0.55, top: 0.75, bottom: 0.2 },
    right: { y: 0.5, top: 0.78, bottom: 0.23 },
    left: { y: 0.5, top: 0.78, bottom: 0.23 },
  },
  'bomber@1': {
    front: { y: 0.674, top: 0.832, bottom: 0.057 },
    back: { y: 0.714, top: 0.941, bottom: 0.053 },
    ...SLEEVES,
  },
  // Its waistband and cuffs, likewise.
  'trucker@1': {
    front: { y: 0.577, top: 0.729, bottom: 0.177 },
    back: { y: 0.627, top: 0.792, bottom: 0.177 },
    right: { y: 0.5, top: 0.855, bottom: 0.145 },
    left: { y: 0.5, top: 0.855, bottom: 0.145 },
  },
  'dress@1': { front: { y: 0.75, top: 0.81, bottom: 0.13 }, back: { y: 0.78, top: 0.85, bottom: 0.13 } },
})

/** Where a print placed for you sits on a render panel of a design's pinned template, if listed. */
export function printSpot({
  template,
  panel,
}: {
  template?: { id: string; version: number }
  panel: PanelId
}): PrintSpot | undefined {
  return template ? PRINT_SPOTS[`${template.id}@${template.version}`]?.[panel] : undefined
}

/** Clear space kept between a print placed for you and the one above or below it, in panel shares. */
export const SLOT_GAP = 0.02

/** A layer's box on its panel, turned as drawn: left and right in panel x, bottom and top in panel y. */
export function layerExtent({ layer, measure = false }: { layer: GraphicLayer | TextLayer; measure?: boolean }) {
  const box = layerBox({ layer, measure })
  const aspect = panelTrueAspect({ layer })
  const cos = Math.abs(Math.cos(layer.rotation))
  const sin = Math.abs(Math.sin(layer.rotation))
  // On the cloth a panel share up is 1 / aspect of one across.
  const halfWidth = (box.width * cos + (box.height * sin) / aspect) / 2
  const halfHeight = (box.height * cos + box.width * sin * aspect) / 2
  return { left: layer.x - halfWidth, right: layer.x + halfWidth, bottom: layer.y - halfHeight, top: layer.y + halfHeight }
}

type Extent = ReturnType<typeof layerExtent>

/**
 * How far up to move a piece placed for you (one layer, or a word wrapped
 * onto two lines) so it lands in the next free slot on its side, not on top
 * of what is already there (beginner audit, 10 Dec: "QUEEN" landed on the
 * crown and neither could be read). It goes at the spot if that is clear;
 * else under everything in its column, if that stays above `bottom`; else
 * over everything, if that stays under `top`; else under, as low as it fits.
 * A piece taller than the band is centred on the spot.
 */
export function freeSlotShift({
  piece,
  others,
  spot,
  measure = false,
}: {
  piece: readonly (GraphicLayer | TextLayer)[]
  /** What already shows on the same side. */
  others: readonly (GraphicLayer | TextLayer)[]
  spot: PrintSpot
  measure?: boolean
}): number {
  if (piece.length === 0) {
    return 0
  }

  const own = joined(piece.map((layer) => layerExtent({ layer, measure })))
  const height = own.top - own.bottom
  const middle = (own.top + own.bottom) / 2
  // At the spot, kept under the top of the band and above its bottom.
  const at = Math.max(spot.bottom + height / 2, Math.min(spot.y, spot.top - height / 2))
  const placed = (centre: number) => ({ ...own, bottom: centre - height / 2, top: centre + height / 2 })

  if (height >= spot.top - spot.bottom) {
    return spot.y - middle
  }

  // Only what shares its column can be in the way.
  const column = others.map((layer) => layerExtent({ layer, measure })).filter((extent) => extent.right > own.left && extent.left < own.right)
  const clear = (box: Extent) => column.every((extent) => extent.top + SLOT_GAP / 2 <= box.bottom || extent.bottom - SLOT_GAP / 2 >= box.top)

  if (clear(placed(at))) {
    return at - middle
  }

  const under = Math.min(...column.map((extent) => extent.bottom)) - SLOT_GAP - height / 2
  const over = Math.max(...column.map((extent) => extent.top)) + SLOT_GAP + height / 2

  if (under - height / 2 >= spot.bottom) {
    return under - middle
  }

  if (over + height / 2 <= spot.top) {
    return over - middle
  }

  return spot.bottom + height / 2 - middle
}

function joined(extents: readonly Extent[]): Extent {
  return {
    left: Math.min(...extents.map((extent) => extent.left)),
    right: Math.max(...extents.map((extent) => extent.right)),
    bottom: Math.min(...extents.map((extent) => extent.bottom)),
    top: Math.max(...extents.map((extent) => extent.top)),
  }
}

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
 * Whether a group is one word repeated over its side (`repeatText`): the same
 * word at one size and one angle. It runs past the face on purpose, to the
 * seams, so reopening the design must not shrink it onto the chest.
 */
function isRepeatedWord({ layers }: { layers: readonly Placed[] }) {
  const [first] = layers
  return (
    layers.length > 1 &&
    first?.kind === 'text' &&
    layers.every((layer) => layer.kind === 'text' && layer.content === first.content && layer.scale === first.scale && layer.rotation === first.rotation)
  )
}

/**
 * A panel's layers with its words and images fitted to its face: each group
 * as one piece, each other one alone. Everything else, a word repeated over
 * the side included, and the order, stay.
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
    const piece = indices.map((index) => layers[index] as Placed)

    if (isRepeatedWord({ layers: piece })) {
      continue
    }

    const fitted = fitToPrintFace({ layers: piece, face })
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
