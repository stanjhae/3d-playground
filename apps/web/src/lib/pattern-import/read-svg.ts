import { signedArea } from '../pattern/bezier.ts'
import { pointInPolygon, type Point2 } from '../pattern/triangulate.ts'
import { parseSeamHint, quantityFrom, type RawPiece, type ReadResult, type SeamHint } from './raw.ts'
import { type Affine, type Subpath, apply, flattenSubpath, isClosed, multiply, parsePath, parseTransform, transformSubpath } from './svg-path.ts'
import { type XmlNode, localName, parseXml, textOf } from './xml.ts'

/**
 * SVG pattern pieces: our own export (`pattern-svg.ts`), Seamly2D and
 * Valentina layouts, FreeSewing drafts, or pieces drawn in Inkscape or
 * Illustrator at true size.
 *
 * Every closed shape is read in millimetres (from the root's `width` and
 * `viewBox`; 96 per inch when it gives no unit), y flipped to run up.
 * Shapes nest: a top-level shape is a piece; a shape inside it nearly as
 * big is its sew line (the outer one was the seam allowance); smaller
 * pairs inside are cut-outs. Text inside a piece names it, short lines
 * across its edge are notches.
 */

const UNIT_MM: Record<string, number> = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, '': 25.4 / 96 }

/** Containers whose shapes are never drawn as they stand. */
const SKIP = new Set(['defs', 'symbol', 'marker', 'clipPath', 'mask', 'pattern', 'style', 'script', 'metadata', 'linearGradient', 'radialGradient', 'filter'])

/** Classes of lines that are marks on a piece, never its edge (ours, FreeSewing's). */
const MARK_CLASSES = /\b(mark|grain|grainline|notch|button|buttonhole|dimension|help|hidden|note|contrast|interfacing|lining-mark|logo|title|scalebox)\b/

type Shape = { ring: Point2[]; curves: Subpath | null; classes: string; area: number; group: string }
type Line = { a: Point2; b: Point2; balance?: boolean }
type Text = { text: string; at: Point2; classes: string; seam: string | null; group: string }

function lengthMm(value: string | undefined): { value: number; unit: string } | null {
  const match = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(value ?? '')
  return match ? { value: Number(match[1]), unit: match[2]!.toLowerCase() } : null
}

/** The root's millimetres per user unit, and its own y-down to y-up flip. */
function rootTransform(svg: XmlNode): { m: Affine; note: string | null } {
  const viewBox = (svg.attrs.viewBox ?? '').split(/[\s,]+/).map(Number)
  const width = lengthMm(svg.attrs.width)
  const height = lengthMm(svg.attrs.height)
  let scaleX = UNIT_MM['']!
  let scaleY = UNIT_MM['']!
  let note: string | null = null

  if (viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2]! > 0 && viewBox[3]! > 0) {
    if (width && width.unit !== '%' && UNIT_MM[width.unit] !== undefined) {
      scaleX = (width.value * UNIT_MM[width.unit]!) / viewBox[2]!
      scaleY = height && height.unit !== '%' && UNIT_MM[height.unit] !== undefined ? (height.value * UNIT_MM[height.unit]!) / viewBox[3]! : scaleX
    }

    if (!width || width.unit === '' || width.unit === 'px') {
      note = 'The SVG gives no real size, so it’s read at 96 per inch: check the pieces’ size.'
    }

    return { m: multiply([scaleX, 0, 0, -scaleY, 0, 0], [1, 0, 0, 1, -viewBox[0]!, -viewBox[1]!]), note }
  }

  if (width && UNIT_MM[width.unit] !== undefined) {
    scaleX = UNIT_MM[width.unit]!
    scaleY = scaleX
  }

  if (!width || width.unit === '' || width.unit === 'px') {
    note = 'The SVG gives no real size, so it’s read at 96 per inch: check the pieces’ size.'
  }

  return { m: [scaleX, 0, 0, -scaleY, 0, 0], note }
}

function numberAttr(node: XmlNode, name: string) {
  const value = Number.parseFloat(node.attrs[name] ?? '0')
  return Number.isFinite(value) ? value : 0
}

/** The shapes, lines, texts and notch marks under `node`, in millimetres, y up. */
function walk(node: XmlNode, m: Affine, out: { shapes: Shape[]; lines: Line[]; texts: Text[]; notchPoints: Point2[]; groups: number }, group: string, classes: string) {
  const name = localName(node)

  if (SKIP.has(name) || node.attrs.display === 'none' || /display\s*:\s*none/.test(node.attrs.style ?? '')) {
    return
  }

  const here = multiply(m, parseTransform(node.attrs.transform))
  const ownClasses = `${classes} ${node.attrs.class ?? ''}`.trim()

  switch (name) {
    case 'svg':
    case 'g':
    case 'a': {
      const id = node.attrs.id ?? node.attrs['data-piece'] ?? ''
      const nextGroup = name === 'g' && (id || node.children.some((child) => localName(child) === 'title')) ? `${group}/${id || `g${(out.groups += 1)}`}` : group

      for (const child of node.children) {
        walk(child, here, out, nextGroup, name === 'g' ? ownClasses : classes)
      }

      return
    }
    case 'path':
    case 'polygon':
    case 'polyline':
    case 'rect': {
      let subpaths: Subpath[] = []

      if (name === 'path') {
        subpaths = parsePath(node.attrs.d ?? '')
      } else if (name === 'rect') {
        const x = numberAttr(node, 'x')
        const y = numberAttr(node, 'y')
        const w = numberAttr(node, 'width')
        const h = numberAttr(node, 'height')

        if (w > 0 && h > 0) {
          subpaths = [{ start: [x, y], segments: [{ to: [x + w, y] }, { to: [x + w, y + h] }, { to: [x, y + h] }], closed: true }]
        }
      } else {
        const values = (node.attrs.points ?? '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)?.map(Number) ?? []
        const points: Point2[] = []

        for (let i = 0; i + 1 < values.length; i += 2) {
          points.push([values[i]!, values[i + 1]!])
        }

        if (points.length >= 2) {
          subpaths = [{ start: points[0]!, segments: points.slice(1).map((to) => ({ to })), closed: name === 'polygon' }]
        }
      }

      for (const sub of subpaths.map((entry) => transformSubpath(entry, here))) {
        if (MARK_CLASSES.test(ownClasses)) {
          continue
        }

        if (isClosed(sub) && sub.segments.length >= 2) {
          const ring = flattenSubpath(sub)
          const curved = sub.segments.some((seg) => seg.c1)

          if (ring.length >= 3) {
            out.shapes.push({ ring, curves: curved ? sub : null, classes: ownClasses, area: Math.abs(signedArea(ring)), group })
          }
        } else {
          const flat = flattenSubpath(sub, 4)

          if (flat.length === 2) {
            out.lines.push({ a: flat[0]!, b: flat[1]! })
          }
        }
      }

      return
    }
    case 'line': {
      if (/\b(grain|mark|button)\b/.test(ownClasses)) {
        return
      }

      out.lines.push({
        a: apply(here, [numberAttr(node, 'x1'), numberAttr(node, 'y1')]),
        b: apply(here, [numberAttr(node, 'x2'), numberAttr(node, 'y2')]),
        // Our exports class their balance notches.
        ...(/\bbalance\b/.test(node.attrs.class ?? '') ? { balance: true } : {}),
      })
      return
    }
    case 'use': {
      const href = node.attrs.href ?? node.attrs['xlink:href'] ?? ''

      // FreeSewing and Seamly2D place notches as a symbol.
      if (/notch/i.test(href)) {
        out.notchPoints.push(apply(here, [numberAttr(node, 'x'), numberAttr(node, 'y')]))
      }

      return
    }
    case 'text': {
      const text = textOf(node)

      if (text) {
        const tspan = node.children.find((child) => localName(child) === 'tspan')
        const x = node.attrs.x ?? tspan?.attrs.x ?? '0'
        const y = node.attrs.y ?? tspan?.attrs.y ?? '0'
        out.texts.push({ text, at: apply(here, [Number.parseFloat(x) || 0, Number.parseFloat(y) || 0]), classes: ownClasses, seam: node.attrs['data-seam'] ?? null, group })
      }

      return
    }
    case 'title': {
      const text = textOf(node)

      if (text && group) {
        out.texts.push({ text, at: [Number.NaN, Number.NaN], classes: 'group-title', seam: null, group })
      }

      return
    }
    default:
      for (const child of node.children) {
        walk(child, here, out, group, classes)
      }
  }
}

const inside = (inner: Shape, outer: Shape) => inner.area < outer.area && inner.ring.every((p) => pointInPolygon(p, outer.ring))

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

/** The piece's name: a `.name` text inside it, its group's title, else the first word-like text inside. */
function nameOf(texts: readonly Text[], piece: Shape, index: number) {
  const within = texts.filter((text) => Number.isFinite(text.at[0]) && pointInPolygon(text.at, piece.ring) && !text.seam)
  const named = within.find((text) => /\bname\b/.test(text.classes))
  const title = texts.find((text) => text.classes === 'group-title' && piece.group.startsWith(text.group) && text.group !== '')
  const wordy = within.find((text) => /[A-Za-z]{3,}/.test(text.text) && !/^\s*(cut|grain|on fold|seam allowance|\d)/i.test(text.text))
  return (named?.text ?? title?.text ?? wordy?.text ?? `Piece ${index + 1}`).trim()
}

export function readSvg(source: string): ReadResult {
  const root = parseXml(source)

  if (!root || localName(root) !== 'svg') {
    return { ok: false, message: 'That file isn’t an SVG we can read.' }
  }

  const { m, note } = rootTransform(root)
  const found = { shapes: [] as Shape[], lines: [] as Line[], texts: [] as Text[], notchPoints: [] as Point2[], groups: 0 }

  for (const child of root.children) {
    walk(child, m, found, '', '')
  }

  // Ignore specks: notch triangles, drill circles, a stray dot (under 4 cm²).
  const shapes = found.shapes.filter((shape) => shape.area >= 400).sort((a, b) => b.area - a.area)
  // Pieces in the file's order.
  const tops = shapes.filter((shape) => !shapes.some((other) => other !== shape && inside(shape, other))).sort((a, b) => found.shapes.indexOf(a) - found.shapes.indexOf(b))
  const pieces: RawPiece[] = []

  tops.forEach((top, index) => {
    const within = shapes.filter((shape) => shape !== top && inside(shape, top))
    // Our export marks the lines: `.sew` inside `.cut`. FreeSewing marks the allowance `sa`.
    const sewByClass = within.find((shape) => /\bsew\b/.test(shape.classes) && shape.area > top.area * 0.5)
    const nearlyAsBig = within.find((shape) => shape.area > top.area * 0.6 && !within.some((other) => other !== shape && other.area > shape.area && inside(shape, other)))
    const sew = sewByClass ?? (/\bsew\b/.test(top.classes) ? null : nearlyAsBig) ?? null
    const outline = sew ?? top
    const rest = within.filter((shape) => shape !== sew && inside(shape, outline))
    // Cut-outs come as a pair (the hole's sew line round its cut line) or are named so.
    const holes = rest
      .filter((shape) => !rest.some((other) => other !== shape && inside(shape, other)))
      .filter((shape) => rest.some((other) => other !== shape && inside(other, shape)) || /\b(hole|cut-?out)\b/.test(shape.classes) || /\bsew\b/.test(shape.classes))
      .map((shape) => shape.ring)
    const edgeRing = top.ring
    const notches = [
      ...found.lines
        .filter((line) => {
          const length = Math.hypot(line.b[0] - line.a[0], line.b[1] - line.a[1])
          return length > 0.5 && length <= 20 && (distanceToRing(line.a, edgeRing) < 1 || distanceToRing(line.b, edgeRing) < 1 || distanceToRing(line.a, outline.ring) < 1 || distanceToRing(line.b, outline.ring) < 1)
        })
        .map((line) => {
          // From the edge inwards.
          const aOut = distanceToRing(line.a, edgeRing) <= distanceToRing(line.b, edgeRing)
          const balance = line.balance ? { balance: true } : {}
          return aOut ? { from: line.a, to: line.b, ...balance } : { from: line.b, to: line.a, ...balance }
        }),
      ...found.notchPoints.filter((p) => distanceToRing(p, edgeRing) < 3 || distanceToRing(p, outline.ring) < 3).map((from) => ({ from })),
    ]
    const texts = found.texts.filter((text) => !Number.isFinite(text.at[0]) || pointInPolygon(text.at, top.ring))
    const rawName = nameOf(found.texts, top, index)
    const mirrored = /\(mirrored\)/i.test(rawName)
    const name = rawName.replace(/\s*\(mirrored\)\s*/i, '').trim()
    const seamHints = texts.flatMap((text): SeamHint[] => {
      if (!text.seam && !/^[A-Z]{1,3}\s/.test(text.text)) {
        return []
      }

      const hint = parseSeamHint(text.text, text.at)
      return hint ? [hint] : []
    })

    pieces.push({
      name,
      outline: outline.curves ? { curves: outline.curves } : { ring: outline.ring },
      holes,
      notches,
      quantity: quantityFrom(texts.map((text) => text.text)),
      material: texts.map((text) => /\b(?:material|fabric)\s*:\s*(\w+)/i.exec(text.text)?.[1]).find(Boolean) ?? null,
      mirrored,
      seamHints,
      allowanceMm: sew ? Math.round(((Math.sqrt(top.area) - Math.sqrt(sew.area)) / 2) * 10) / 10 : null,
      ownFrame: false,
    })
  })

  if (pieces.length === 0) {
    return { ok: false, message: 'No pattern pieces in that SVG: we look for closed outlines at least 2 cm across.' }
  }

  return { ok: true, kind: 'svg', pieces, notes: note ? [note] : [] }
}
