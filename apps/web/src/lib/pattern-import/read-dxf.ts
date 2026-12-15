import DxfParser from 'dxf-parser'
import type { IDxf, IEntity, IInsertEntity, ILineEntity, ILwpolylineEntity, IPointEntity, IPolylineEntity, ITextEntity } from 'dxf-parser'

import { signedArea } from '../pattern/bezier.ts'
import { pointInPolygon, type Point2 } from '../pattern/triangulate.ts'
import { cleanRing } from './fit.ts'
import { parseSeamHint, quantityFrom, type RawPiece, type ReadResult } from './raw.ts'

/**
 * DXF in the AAMA/ASTM D6673 layout (R10/R12, as CLO 3D, Gerber, Lectra,
 * Optitex, Seamly2D/Valentina and our own `pattern-dxf.ts` write it):
 * each piece a BLOCK, its layers by number.
 *
 *   1 cut line (the boundary) and the keyword text: `Piece Name:`,
 *     `Quantity:`, `Material:`, `Size:`; outside the blocks, the style's
 *     `Sample Size:` and `Units:`
 *   2 turn points · 3 curve points (vertices of the boundary)
 *   4 notches · 7 grain line · 11 cut-outs · 14 sew line · 15 notes
 *
 * The piece's outline is its sew line when there is one, else the
 * boundary. A graded file (a block per piece per size) gives the sample
 * size. A file with no blocks is read the same way from its entities,
 * each closed layer 1 line a piece.
 */

const INCH_MM = 25.4

type Entity = IEntity & Partial<ITextEntity & IPointEntity & ILineEntity & IPolylineEntity & ILwpolylineEntity & IInsertEntity>

/** AAMA layer numbers, from names like `1`, `L14` or `14 SEW`. */
function layerNumber(layer: string | undefined) {
  const match = /(\d+)/.exec(layer ?? '')
  return match ? Number(match[1]) : -1
}

/** A polyline's points, any bulge (arc) in it drawn as short chords. */
function polylinePoints(entity: Entity): { points: Point2[]; closed: boolean } {
  const vertices = (entity.vertices ?? []) as { x: number; y: number; bulge?: number }[]
  const closed = Boolean(entity.shape)
  const out: Point2[] = []

  vertices.forEach((vertex, index) => {
    out.push([vertex.x, vertex.y])
    const next = vertices[index + 1] ?? (closed ? vertices[0] : undefined)
    const bulge = vertex.bulge ?? 0

    if (!next || Math.abs(bulge) < 1e-9) {
      return
    }

    // The arc from this vertex to the next: bulge is tan(angle / 4).
    const angle = 4 * Math.atan(bulge)
    const chord = Math.hypot(next.x - vertex.x, next.y - vertex.y)
    const radius = chord / (2 * Math.sin(angle / 2))
    const mx = (vertex.x + next.x) / 2
    const my = (vertex.y + next.y) / 2
    const h = radius * Math.cos(angle / 2)
    const nx = -(next.y - vertex.y) / chord
    const ny = (next.x - vertex.x) / chord
    const cx = mx + nx * h
    const cy = my + ny * h
    const start = Math.atan2(vertex.y - cy, vertex.x - cx)
    const steps = Math.max(2, Math.ceil(Math.abs(angle) / (Math.PI / 16)))

    for (let k = 1; k < steps; k += 1) {
      const a = start + (angle * k) / steps
      out.push([cx + Math.abs(radius) * Math.cos(a), cy + Math.abs(radius) * Math.sin(a)])
    }
  })

  return { points: out, closed }
}

/** Open lines on one layer joined end to end into closed rings (a boundary drawn as LINEs). */
function chainRings(lines: Point2[][], epsilon = 0.05): Point2[][] {
  const left = lines.map((line) => [...line])
  const rings: Point2[][] = []

  while (left.length > 0) {
    const ring = left.shift()!
    let grew = true

    while (grew) {
      grew = false
      const end = ring[ring.length - 1]!

      for (let i = 0; i < left.length; i += 1) {
        const line = left[i]!
        const near = (p: Point2) => Math.hypot(p[0] - end[0], p[1] - end[1]) <= epsilon

        if (near(line[0]!) || near(line[line.length - 1]!)) {
          const ordered = near(line[0]!) ? line : [...line].reverse()
          ring.push(...ordered.slice(1))
          left.splice(i, 1)
          grew = true
          break
        }
      }
    }

    const first = ring[0]!
    const last = ring[ring.length - 1]!

    if (ring.length >= 4 && Math.hypot(first[0] - last[0], first[1] - last[1]) <= epsilon) {
      rings.push(cleanRing(ring))
    }
  }

  return rings
}

function textOf(entity: Entity) {
  return String(entity.text ?? '')
    .replace(/\\P/g, ' ')
    .replace(/\{\\[^;]*;|[{}]/g, '')
    .trim()
}

type Gathered = {
  closed: Map<number, Point2[][]>
  open: Map<number, Point2[][]>
  points: Map<number, Point2[]>
  texts: { layer: number; text: string; at: Point2 }[]
}

function gather(entities: readonly Entity[], scale: number): Gathered {
  const out: Gathered = { closed: new Map(), open: new Map(), points: new Map(), texts: [] }
  const push = <T>(map: Map<number, T[]>, key: number, value: T) => map.set(key, [...(map.get(key) ?? []), value])
  const s = (x: number, y: number): Point2 => [x * scale, y * scale]

  for (const entity of entities) {
    const layer = layerNumber(entity.layer)

    switch (entity.type) {
      case 'POLYLINE':
      case 'LWPOLYLINE': {
        const { points, closed } = polylinePoints(entity)
        const scaled = points.map(([x, y]) => s(x, y))
        const first = scaled[0]
        const last = scaled[scaled.length - 1]
        const shut = closed || (scaled.length > 3 && first && last && Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.05)

        if (scaled.length >= 2) {
          push(shut ? out.closed : out.open, layer, shut ? cleanRing(scaled) : scaled)
        }

        break
      }
      case 'LINE': {
        const [a, b] = entity.vertices ?? []

        if (a && b) {
          push(out.open, layer, [s(a.x, a.y), s(b.x, b.y)])
        }

        break
      }
      case 'POINT':
        if (entity.position) {
          push(out.points, layer, s(entity.position.x, entity.position.y))
        }

        break
      case 'TEXT':
      case 'MTEXT': {
        const at = entity.startPoint ?? (entity as unknown as { position?: { x: number; y: number } }).position

        out.texts.push({ layer, text: textOf(entity), at: at ? s(at.x, at.y) : [0, 0] })
        break
      }
    }
  }

  // A boundary drawn as separate lines.
  for (const layer of [1, 14, 11]) {
    if (!out.closed.has(layer) && out.open.has(layer)) {
      const rings = chainRings(out.open.get(layer)!)

      if (rings.length > 0) {
        out.closed.set(layer, rings)
      }
    }
  }

  return out
}

const area = (ring: readonly Point2[]) => Math.abs(signedArea(ring))
const inside = (inner: readonly Point2[], outer: readonly Point2[]) => inner.every((p) => pointInPolygon(p, outer))

/** Index of the ring vertex nearest `p`, if within `reach`. */
function nearestVertex(ring: readonly Point2[], p: Point2, reach: number) {
  let best = -1
  let bestAway = reach

  ring.forEach((q, index) => {
    const away = Math.hypot(q[0] - p[0], q[1] - p[1])

    if (away <= bestAway) {
      bestAway = away
      best = index
    }
  })

  return best
}

function distanceToRing(p: Point2, ring: readonly Point2[]) {
  let best = Infinity

  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    const ux = b[0] - a[0]
    const uy = b[1] - a[1]
    const len2 = ux * ux + uy * uy
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / len2)) : 0
    best = Math.min(best, Math.hypot(p[0] - (a[0] + ux * t), p[1] - (a[1] + uy * t)))
  }

  return best
}

/**
 * The sew line vertex a boundary mark came from: the boundary is the sew
 * line pushed out by the allowance, each vertex along its corner's
 * bisector (or, at a sharp corner, out square from each side). Matched
 * against those places, else the nearest vertex.
 */
function sourceVertex(sew: readonly Point2[], mark: Point2, allowances: readonly number[]) {
  const allowance = Math.max(...allowances)
  const n = sew.length
  const right = (a: Point2, b: Point2): Point2 => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(b[1] - a[1]) / length, -(b[0] - a[0]) / length]
  }
  // Pushed outward: to the right on a counter-clockwise ring, the left on a clockwise one.
  const side = signedArea(sew) >= 0 ? 1 : -1
  let best = -1
  let bestAway = Math.max(1, allowance * 0.1)

  for (let i = 0; i < n; i += 1) {
    const p = sew[i]!
    const n1 = right(sew[(i - 1 + n) % n]!, p)
    const n2 = right(p, sew[(i + 1) % n]!)
    const det = n1[0] * n2[1] - n1[1] * n2[0]
    const places: Point2[] = []

    // Each side may have its own allowance (ours: a hem's 25 mm, a side seam's 10 mm): the vertex is where the two offset lines meet, or each side's own, cut square.
    for (const a of allowances) {
      for (const b of allowances) {
        const d1 = a * side
        const d2 = b * side
        places.push([p[0] + n1[0] * d1, p[1] + n1[1] * d1], [p[0] + n2[0] * d2, p[1] + n2[1] * d2])

        if (Math.abs(det) > 1e-9) {
          places.push([p[0] + (d1 * n2[1] - d2 * n1[1]) / det, p[1] + (d2 * n1[0] - d1 * n2[0]) / det])
        }
      }
    }

    for (const place of places) {
      const away = Math.hypot(place[0] - mark[0], place[1] - mark[1])

      if (away < bestAway) {
        bestAway = away
        best = i
      }
    }
  }

  return best >= 0 ? best : nearestVertex(sew, mark, allowance * 3)
}

/** The keyword's value from a piece's texts (`Piece Name: Front` is `Front`). */
function keyword(texts: Gathered['texts'], name: string) {
  const pattern = new RegExp(`^\\s*${name}\\s*:\\s*(.*)$`, 'i')

  for (const { text } of texts) {
    const match = pattern.exec(text)

    if (match) {
      return match[1]!.trim()
    }
  }

  return null
}

/** One piece from its entities, or null when they hold no boundary. */
function pieceFrom({ gathered, fallbackName, ownFrame, mirrored }: { gathered: Gathered; fallbackName: string; ownFrame: boolean; mirrored: boolean }): RawPiece | null {
  const boundaries = [...(gathered.closed.get(1) ?? [])].sort((a, b) => area(b) - area(a))
  const boundary = boundaries[0]

  if (!boundary || boundary.length < 3) {
    return null
  }

  const sewRings = [...(gathered.closed.get(14) ?? [])].sort((a, b) => area(b) - area(a))
  // The sew line is the biggest layer 14 ring inside the boundary, not much smaller than it.
  const sew = sewRings.find((ring) => inside(ring, boundary) && area(ring) > area(boundary) * 0.5) ?? null
  const outline = sew ?? boundary
  const cutOuts = gathered.closed.get(11) ?? []
  // A cut-out's own sew line (layer 14, around its layer 11 cut line) is the hole; else its cut line.
  const holes = cutOuts
    .filter((ring) => inside(ring, outline))
    .map((cut) => sewRings.find((ring) => ring !== sew && inside(cut, ring) && area(ring) < area(cut) * 2) ?? cut)
  // The allowance: as the notes give it (ours do), else the nearest the boundary comes to the sew line.
  // Ours also give a hem's and the neckline's, which the cut line takes along those edges.
  const stated = gathered.texts.map(({ text }) => /seam allowance\s*:\s*([\d.]+)\s*mm/i.exec(text)?.[1]).find(Boolean)
  const others = gathered.texts.flatMap(({ text }) => {
    const found = /^\s*(?:hem|neck(?:line)?) allowance\s*:\s*([\d.]+)\s*mm/i.exec(text)?.[1]
    return found ? [Number(found)] : []
  })
  const allowance = sew ? (stated ? Number(stated) : Math.min(...boundary.map((p) => distanceToRing(p, sew)))) : null
  const allowances = allowance ? [...new Set([allowance, ...others])] : []
  const marks = (layer: number) =>
    (gathered.points.get(layer) ?? [])
      .map((p) => (sew && allowance ? sourceVertex(sew, p, allowances) : nearestVertex(outline, p, 0.05)))
      .filter((index) => index >= 0)
  const turn = marks(2)
  const curve = marks(3).filter((index) => !turn.includes(index))
  const notches: { from: Point2; to?: Point2 }[] = [...(gathered.open.get(4) ?? []).map((line) => ({ from: line[0]!, to: line[line.length - 1]! })), ...(gathered.points.get(4) ?? []).map((from) => ({ from }))]
  // Our exports name their balance notches by where each starts on the cut line.
  const balanceAt = gathered.texts.flatMap(({ text }) => {
    const match = /^\s*balance notch\s*:\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)/i.exec(text)
    return match ? [[Number(match[1]), Number(match[2])] as Point2] : []
  })
  // A notch line starts on the cut line: flip one drawn the other way.
  const orientedNotches = notches
    .map((notch) => (notch.to && !pointInPolygon(notch.to, boundary) && pointInPolygon(notch.from, boundary) ? { from: notch.to, to: notch.from } : notch))
    .map((notch) => (balanceAt.some((at) => Math.hypot(at[0] - notch.from[0], at[1] - notch.from[1]) < 0.2) ? { ...notch, balance: true } : notch))
  const texts = gathered.texts
  const name = keyword(texts, 'Piece Name') ?? fallbackName
  const seamHints = texts.flatMap(({ text }) => {
    const hint = parseSeamHint(text)
    return hint ? [hint] : []
  })

  return {
    name,
    outline: { ring: outline, breaks: [...turn, ...curve], smooth: curve },
    holes,
    notches: orientedNotches,
    quantity: quantityFrom(texts.filter(({ text }) => /^\s*quantity\s*:/i.test(text)).map(({ text }) => text)),
    material: keyword(texts, 'Material'),
    // Our own export notes the mirror of a pair it drew as two pieces ("Cut 1, mirror of Right sleeve").
    mirrored: mirrored || texts.some(({ text }) => /^\s*cut \d+, mirror of /i.test(text)),
    seamHints,
    allowanceMm: allowance === null ? null : Math.round(allowance * 10) / 10,
    ownFrame,
  }
}

/** Millimetres per drawing unit, from the header or the style's `Units:` note. */
function unitScale(dxf: IDxf, styleTexts: readonly string[]) {
  const insunits = dxf.header?.$INSUNITS
  const measurement = dxf.header?.$MEASUREMENT

  switch (insunits) {
    case 1:
      return INCH_MM
    case 2:
      return INCH_MM * 12
    case 4:
      return 1
    case 5:
      return 10
    case 6:
      return 1000
  }

  if (styleTexts.some((text) => /^\s*units\s*:\s*english/i.test(text))) {
    return INCH_MM
  }

  if (styleTexts.some((text) => /^\s*units\s*:\s*metric/i.test(text))) {
    return 1
  }

  return measurement === 0 ? INCH_MM : 1
}

export function readDxf(text: string): ReadResult {
  let dxf: IDxf | null = null

  try {
    dxf = new DxfParser().parseSync(text)
  } catch {
    dxf = null
  }

  if (!dxf) {
    return { ok: false, message: 'That file isn’t a DXF we can read.' }
  }

  const notes: string[] = []
  const entities = (dxf.entities ?? []) as Entity[]
  const styleTexts = entities.filter((entity) => entity.type === 'TEXT' || entity.type === 'MTEXT').map(textOf)
  const scale = unitScale(dxf, styleTexts)

  if (scale !== 1) {
    notes.push(scale === INCH_MM ? 'Read in inches and converted to millimetres.' : `Converted to millimetres (× ${scale}).`)
  }

  const inserts = entities.filter((entity) => entity.type === 'INSERT' && entity.name && dxf.blocks?.[entity.name])
  const pieces: RawPiece[] = []

  if (inserts.length > 0) {
    const sample = styleTexts.map((entry) => /^\s*sample size\s*:\s*(.+)$/i.exec(entry)?.[1]?.trim()).find(Boolean) ?? null
    const candidates = inserts.flatMap((insert) => {
      const block = dxf.blocks[insert.name!]!
      const gathered = gather((block.entities ?? []) as Entity[], scale)
      const size = keyword(gathered.texts, 'Size')
      // A block inserted flipped across is a mirrored piece.
      const mirrored = (insert.xScale ?? 1) < 0

      if (mirrored) {
        for (const map of [gathered.closed, gathered.open]) {
          for (const [layer, rings] of map) {
            map.set(
              layer,
              rings.map((ring) => ring.map(([x, y]): Point2 => [-x, y])),
            )
          }
        }

        for (const [layer, points] of gathered.points) {
          gathered.points.set(
            layer,
            points.map(([x, y]): Point2 => [-x, y]),
          )
        }
      }

      const piece = pieceFrom({ gathered, fallbackName: insert.name!, ownFrame: true, mirrored })
      return piece ? [{ piece, size }] : []
    })
    const sizes = [...new Set(candidates.map((entry) => entry.size).filter(Boolean))]
    const keep = sizes.length > 1 ? (sizes.includes(sample) ? sample : sizes[0]) : null

    if (keep) {
      notes.push(`A graded file: took the ${keep} size of ${sizes.length}.`)
    }

    pieces.push(...candidates.filter((entry) => !keep || entry.size === keep).map((entry) => entry.piece))
  } else {
    // No blocks: each closed layer 1 line is a piece, with what lies inside it.
    const all = gather(entities, scale)
    const boundaries = (all.closed.get(1) ?? []).filter((ring) => !(all.closed.get(1) ?? []).some((other) => other !== ring && area(other) > area(ring) && inside(ring, other)))

    boundaries.forEach((boundary, index) => {
      const within = (p: Point2) => pointInPolygon(p, boundary)
      const pick = <T>(map: Map<number, T[]>, test: (value: T) => boolean) => new Map([...map].map(([layer, values]) => [layer, values.filter(test)] as const))
      const gathered: Gathered = {
        closed: pick(all.closed, (ring) => ring === boundary || inside(ring, boundary)),
        open: pick(all.open, (line) => line.some(within) || line.some((p) => boundary.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1))),
        points: pick(all.points, (p) => within(p) || boundary.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05)),
        texts: all.texts.filter(({ at }) => within(at)),
      }
      gathered.closed.set(1, [boundary])
      const piece = pieceFrom({ gathered, fallbackName: `Piece ${index + 1}`, ownFrame: false, mirrored: false })

      if (piece) {
        pieces.push(piece)
      }
    })
  }

  if (pieces.length === 0) {
    return { ok: false, message: 'No pattern pieces in that DXF: we look for closed cut lines on layer 1 (AAMA).' }
  }

  return { ok: true, kind: 'dxf', pieces, notes }
}
