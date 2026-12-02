import {
  type CanonicalColourway,
  type CanonicalDocument,
  type Color,
  type GarmentBase,
  COLOURWAY_LIMITS,
  isColourwayName,
} from './canonical-document.ts'

/**
 * Colourways (2 Dec): one design offered in up to four colourings, as real
 * fashion ranges are. The first colourway is the design as drawn. Each other
 * one swaps two colours when it is shown:
 *
 * - its `cloth` for the base's colour (a patterned base's ground);
 * - its `print`, when set, for the design's print colour: the colour most
 *   used by its words, brush marks and recoloured graphics (`printColourOf`).
 *
 * Nothing else changes: layout, art and fabric are shared by every colourway.
 * Showing one is `applyColourway`, a pure function of the stored document, so
 * the studio, the share page's 3D view and any later render agree.
 */

export const COLOURWAY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** The colours a voter sees for one colourway: its cloth, and its print when it has one. */
export type ColourwaySwatch = {
  id: string
  name: string
  cloth: Color
  print: Color | null
}

/** The base's own colour: a solid's colour, or a pattern's ground. */
export function clothColourOf({ base }: { base: GarmentBase }): Color {
  return base.kind === 'solid' ? base.color : base.colors[0]
}

function withCloth({ base, cloth }: { base: GarmentBase; cloth: Color }): GarmentBase {
  return base.kind === 'solid' ? { ...base, color: cloth } : { ...base, colors: [cloth, base.colors[1]] }
}

/**
 * The design's print colour: the colour its visible words, brush marks and
 * recoloured graphics use most, counted once per word, mark or swap. Ties go
 * to the first in panel and layer order. Null when it has none of these.
 */
export function printColourOf({ document }: { document: CanonicalDocument }): Color | null {
  const counts = new Map<Color, number>()
  const add = (color: Color) => counts.set(color, (counts.get(color) ?? 0) + 1)

  for (const panel of Object.values(document.panels)) {
    for (const layer of panel.layers) {
      if (!layer.visible) {
        continue
      }

      if (layer.kind === 'text') {
        add(layer.color)
      } else if (layer.kind === 'paint') {
        for (const stroke of layer.strokes) {
          if (stroke.tool === 'brush') {
            add(stroke.color)
          }
        }
      } else if (layer.kind === 'image' && layer.recolor) {
        for (const to of Object.values(layer.recolor)) {
          add(to)
        }
      }
    }
  }

  let best: Color | null = null
  let bestCount = 0

  // Map order is insertion order, so the first colour met wins a tie.
  for (const [color, count] of counts) {
    if (count > bestCount) {
      best = color
      bestCount = count
    }
  }

  return best
}

/**
 * The document with every use of `from` in its print drawn in `to`: words
 * (fill and outline), brush marks, recoloured graphics and pattern fills.
 * A graphic swap that would come back to its own colour is dropped, as
 * swaps are stored only when they change something.
 */
function swapPrintColour({ document, from, to }: { document: CanonicalDocument; from: Color; to: Color }): CanonicalDocument {
  if (from === to) {
    return document
  }

  const swap = (color: Color) => (color === from ? to : color)
  const panels = Object.fromEntries(
    Object.entries(document.panels).map(([panelId, panel]) => [
      panelId,
      {
        ...panel,
        layers: panel.layers.map((layer) => {
          if (layer.kind === 'text') {
            return {
              ...layer,
              color: swap(layer.color),
              ...(layer.outline ? { outline: { ...layer.outline, color: swap(layer.outline.color) } } : {}),
            }
          }

          if (layer.kind === 'paint') {
            return {
              ...layer,
              strokes: layer.strokes.map((stroke) => (stroke.tool === 'brush' ? { ...stroke, color: swap(stroke.color) } : stroke)),
            }
          }

          if (layer.kind === 'image' && layer.recolor) {
            const entries = Object.entries(layer.recolor)
              .map(([source, target]) => [source, swap(target)] as const)
              .filter(([source, target]) => source !== target)
            const { recolor: _old, ...rest } = layer
            return entries.length ? { ...rest, recolor: Object.fromEntries(entries) as Record<Color, Color> } : rest
          }

          if (layer.kind === 'fill' && 'pattern' in layer.source) {
            const [ground, ink] = layer.source.colors
            return { ...layer, source: { ...layer.source, colors: [swap(ground), swap(ink)] as [Color, Color] } }
          }

          return layer
        }),
      },
    ]),
  )

  return { ...document, panels }
}

/**
 * The document drawn in one of its colourways. The first colourway, an
 * unknown id or null give the document as it is. The result keeps its
 * colourways, so it validates as the stored one does.
 */
export function applyColourway({
  document,
  colourwayId,
}: {
  document: CanonicalDocument
  colourwayId: string | null
}): CanonicalDocument {
  const index = colourwayId ? (document.colourways?.findIndex((entry) => entry.id === colourwayId) ?? -1) : -1

  if (index <= 0) {
    return document
  }

  const colourway = document.colourways![index]!
  const print = printColourOf({ document })
  const recoloured = colourway.print && print ? swapPrintColour({ document, from: print, to: colourway.print }) : document
  return colourway.cloth ? { ...recoloured, base: withCloth({ base: recoloured.base, cloth: colourway.cloth }) } : recoloured
}

/** Each colourway with the colours it shows, the first's taken from the design itself. */
export function colourwaySwatches({ document }: { document: CanonicalDocument }): ColourwaySwatch[] {
  const colourways = document.colourways ?? []
  const cloth = clothColourOf({ base: document.base })
  const print = printColourOf({ document })

  return colourways.map((entry, index) => ({
    id: entry.id,
    name: entry.name,
    cloth: index === 0 ? cloth : (entry.cloth ?? cloth),
    print: index === 0 ? print : (entry.print ?? print),
  }))
}

/**
 * The document with `colourwayId` as its first colourway: the design is
 * redrawn in that colourway's colours, and the old first one keeps the
 * colours it had, so every colourway still looks as it did. Others stay
 * where they are. An unknown id, or the first already, changes nothing.
 */
export function makeColourwayFirst({
  document,
  colourwayId,
}: {
  document: CanonicalDocument
  colourwayId: string
}): CanonicalDocument {
  const colourways = document.colourways ?? []
  const index = colourways.findIndex((entry) => entry.id === colourwayId)

  if (index <= 0) {
    return document
  }

  const chosen = colourways[index]!
  const old = colourways[0]!
  const oldPrint = printColourOf({ document })
  const redrawn = applyColourway({ document, colourwayId })
  const kept: CanonicalColourway = {
    id: old.id,
    name: old.name,
    cloth: clothColourOf({ base: document.base }),
    // The print is swapped back only where the chosen one swapped it.
    ...(chosen.print && oldPrint ? { print: oldPrint } : {}),
  }
  const next = colourways.map((entry, at) => (at === 0 ? { id: chosen.id, name: chosen.name } : at === index ? kept : entry))
  return { ...redrawn, colourways: next }
}

/** A name a person typed, as stored: trimmed, cut to the limit, control characters dropped. */
export function cleanColourwayName({ value }: { value: string }) {
  // eslint-disable-next-line no-control-regex -- dropping control characters is the point
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, COLOURWAY_LIMITS.nameLength).trim()
}

/** A name not yet used: "Colourway 2", "Colourway 3"… */
export function nextColourwayName({ taken }: { taken: readonly string[] }) {
  for (let n = 2; ; n += 1) {
    const name = `Colourway ${n}`

    if (!taken.includes(name)) {
      return name
    }
  }
}

const COLOR = /^#[0-9a-f]{6}$/

function readColor(value: unknown): Color | null {
  return typeof value === 'string' && COLOR.test(value) ? (value as Color) : null
}

/**
 * The colourways a published version offers, read from its stored JSON for
 * the share page's swatches: id, name and cloth only (the print is shown in
 * 3D). Anything malformed gives null, and the page offers no colourways.
 */
export function publicColourways({ base, colourways }: { base: unknown; colourways: unknown }): Array<Omit<ColourwaySwatch, 'print'>> | null {
  if (!Array.isArray(colourways) || colourways.length < COLOURWAY_LIMITS.min || colourways.length > COLOURWAY_LIMITS.max) {
    return null
  }

  const record = (base ?? {}) as { kind?: unknown; color?: unknown; colors?: unknown }
  const ground = readColor(record.kind === 'solid' ? record.color : Array.isArray(record.colors) ? record.colors[0] : null)

  if (!ground) {
    return null
  }

  const swatches: Array<Omit<ColourwaySwatch, 'print'>> = []

  for (const [index, entry] of colourways.entries()) {
    const value = (entry ?? {}) as { id?: unknown; name?: unknown; cloth?: unknown }
    const cloth = index === 0 ? ground : readColor(value.cloth)

    if (
      typeof value.id !== 'string' ||
      !COLOURWAY_ID_PATTERN.test(value.id) ||
      typeof value.name !== 'string' ||
      !isColourwayName({ value: value.name }) ||
      !cloth
    ) {
      return null
    }

    swatches.push({ id: value.id, name: value.name, cloth })
  }

  return swatches
}
