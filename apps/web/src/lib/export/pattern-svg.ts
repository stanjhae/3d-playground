import type { Point2 } from '../pattern/triangulate.ts'
import { DEFAULT_FIT_SIZE } from '../fit-estimate.ts'
import { ALLOWANCES, type Allowances, NOTCH_DEPTH_MM, allowanceText, boundsOf, formatMm, type ExportPiece, type GradedCheck, gradedCheckLines, type SizedPieces } from './pattern-pieces.ts'
import { pocketPrintText, sewnEdgesText } from '../pattern/trims.ts'

/**
 * Pattern pieces as one SVG at true size: one user unit is one millimetre
 * and the document says so (`width="…mm"`), so it prints and imports 1:1.
 * Each piece is a group with its cut line (solid), sew line (dashed),
 * notches, grain line and labelled seams. Pieces stand side by side.
 */

export const SVG_GAP_MM = 40
const MARGIN_MM = 20

export type PlacedPiece = { piece: ExportPiece; /** Where the piece's own (0, 0) lands, page millimetres, y down. */ x: number; y: number }

/** Pieces left to right, tops lined up, `gap` apart: page millimetres, y down. */
export function placePiecesInRow({ pieces, gap = SVG_GAP_MM, margin = MARGIN_MM }: { pieces: readonly ExportPiece[]; gap?: number; margin?: number }) {
  let cursor = margin
  const placed: PlacedPiece[] = pieces.map((piece) => {
    const at = { piece, x: cursor - piece.bounds.minX, y: margin + piece.bounds.maxY }
    cursor += piece.widthMm + gap
    return at
  })
  const width = Math.max(cursor - gap + margin, 2 * margin)
  const height = Math.max(0, ...pieces.map((piece) => piece.heightMm)) + 2 * margin

  return { placed, width, height }
}

function escapeXml(text: string) {
  return text.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

const round = (value: number) => Math.round(value * 100) / 100

/** A piece point on the page: flipped so y runs down. */
function toPage(point: Point2, at: { x: number; y: number }): Point2 {
  return [round(at.x + point[0]), round(at.y - point[1])]
}

function pathOf(ring: readonly Point2[], at: { x: number; y: number }, closed = true) {
  const points = ring.map((point) => toPage(point, at))
  return points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join(' ') + (closed ? ' Z' : '')
}

/**
 * The download's credit (`exportCredit`) as SVG keeps it: in `<metadata>`,
 * which tools read, and after the description, which people see.
 */
function creditParts({ copyright }: { copyright?: string }) {
  return copyright ? { metadata: [`<metadata>${escapeXml(copyright)}</metadata>`], desc: ` ${escapeXml(copyright)}.` } : { metadata: [], desc: '' }
}

export function patternSvg({
  pieces,
  title,
  allowances = ALLOWANCES,
  copyright,
}: {
  pieces: readonly ExportPiece[]
  title: string
  allowances?: Allowances
  /** "© 2026 Ana, CC BY 4.0" (`exportCredit`). */
  copyright?: string
}) {
  const credit = creditParts({ copyright })
  const { placed, width, height } = placePiecesInRow({ pieces })
  const body = placed.map(({ piece, x, y }) => {
    const at = { x, y }
    const [labelX, labelY] = toPage([(piece.bounds.minX + piece.bounds.maxX) / 2, (piece.bounds.minY + piece.bounds.maxY) / 2], at)
    const [grainA, grainB] = piece.grain.map((point) => toPage(point, at))
    const notches = piece.notches
      .map(({ cut, out, balance }) => {
        const [x1, y1] = toPage(cut, at)
        const [x2, y2] = toPage([cut[0] - out[0] * NOTCH_DEPTH_MM, cut[1] - out[1] * NOTCH_DEPTH_MM], at)
        // Balance notches are classed, so our importer matches them along a seam instead of ending one there.
        return `<line${balance ? ' class="balance"' : ''} x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`
      })
      .join('')
    const seams = piece.seams
      .map((seam) => {
        const [sx, sy] = toPage(seam.labelAt, at)
        return `<text x="${sx}" y="${sy}" data-seam="${escapeXml(seam.seamId)}">${escapeXml(`${seam.label} ${formatMm(seam.lengthMm)}`)}</text>`
      })
      .join('')
    const holes = piece.holes
      .map((hole) => `<path class="cut" d="${pathOf(hole.cutLine, at)}"/><path class="sew" d="${pathOf(hole.sewLine, at)}"/>`)
      .join('')
    const name = `${piece.label}${piece.mirrored ? ' (mirrored)' : ''}`
    // Trims: where a pocket is sewn on (its sew line, dotted) and each button (a ring and a cross).
    const marks = [
      ...piece.marks.pockets.map((ring) => `<path class="mark" d="${pathOf(ring, at)}"/>`),
      ...piece.marks.buttons.map(({ at: point, sizeMm }) => {
        const [bx, by] = toPage(point, at)
        const r = round(sizeMm / 2)
        return `<g class="button"><circle cx="${bx}" cy="${by}" r="${r}"/><line x1="${round(bx - r)}" y1="${by}" x2="${round(bx + r)}" y2="${by}"/><line x1="${bx}" y1="${round(by - r)}" x2="${bx}" y2="${round(by + r)}"/></g>`
      }),
    ].join('')
    const sewnOnto = piece.sewnOnto
      ? `<text class="size" x="${labelX}" y="${round(labelY + 25)}">${escapeXml(`Sew onto ${piece.sewnOnto.label}: ${sewnEdgesText(piece.sewnOnto.edges)}`)}</text>` +
        `<text class="size" x="${labelX}" y="${round(labelY + 33)}" data-pocket-print="${piece.sewnOnto.print}">${escapeXml(pocketPrintText({ print: piece.sewnOnto.print, host: piece.sewnOnto.label }))}</text>`
      : ''

    return [
      `<g id="piece-${escapeXml(piece.id)}" data-piece="${escapeXml(piece.id)}">`,
      `<title>${escapeXml(name)}</title>`,
      `<path class="cut" d="${pathOf(piece.cutLine, at)}"/>`,
      `<path class="sew" d="${pathOf(piece.sewLine, at)}"/>`,
      holes,
      `<g class="notch">${notches}</g>`,
      `<line class="grain" x1="${grainA![0]}" y1="${grainA![1]}" x2="${grainB![0]}" y2="${grainB![1]}" marker-start="url(#arrow)" marker-end="url(#arrow)"/>`,
      `<text class="name" x="${labelX}" y="${labelY}">${escapeXml(name)}</text>`,
      `<text class="cut-note" x="${labelX}" y="${round(labelY + 9)}" data-quantity="${piece.cut.quantity}">${escapeXml(piece.cut.note)}</text>`,
      `<text class="size" x="${labelX}" y="${round(labelY + 17)}">${escapeXml(`${formatMm(piece.widthMm)} × ${formatMm(piece.heightMm)}`)}</text>`,
      `<g class="seam">${seams}</g>`,
      marks ? `<g class="trims">${marks}</g>` : '',
      sewnOnto,
      `</g>`,
    ].join('')
  })

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${round(width)}mm" height="${round(height)}mm" viewBox="0 0 ${round(width)} ${round(height)}">`,
    `<title>${escapeXml(title || 'Untitled design')}: pattern pieces</title>`,
    `<desc>Millimetres, 1:1. Solid: cut line. Dashed: sew line; the allowance is ${allowanceText(allowances)}. Ticks: notches, ${NOTCH_DEPTH_MM} mm in from the cut line: balance notches on armholes and sleeve caps (one at the front, two at the back) and a seam's end partway along an edge. Arrow: straight grain. Letters pair the edges sewn together. Dotted: where a pocket is sewn on. Ringed cross: a button.${credit.desc}</desc>`,
    ...credit.metadata,
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#1a1c22"/></marker></defs>`,
    `<style>.cut{fill:none;stroke:#1a1c22;stroke-width:0.5}.sew{fill:none;stroke:#e0141f;stroke-width:0.35;stroke-dasharray:3 2}.notch line{stroke:#1a1c22;stroke-width:0.5}.grain{stroke:#1a1c22;stroke-width:0.35}text{font-family:Helvetica,Arial,sans-serif;fill:#1a1c22;text-anchor:middle}.name{font-size:8px;font-weight:600}.cut-note{font-size:6px;font-weight:600}.size{font-size:5px}.seam text{font-size:5px;fill:#e0141f}.mark{fill:none;stroke:#1a1c22;stroke-width:0.35;stroke-dasharray:1 1.5}.button circle,.button line{fill:none;stroke:#1a1c22;stroke-width:0.35}</style>`,
    ...body,
    `</svg>`,
    '',
  ].join('\n')
}

/**
 * Each size's stroke in a nest: the sample size solid and dark, the rest
 * in colours told apart without colour vision too (Okabe–Ito), each with
 * its own dash, none solid and none like the sew line's `3 2`.
 */
export const NEST_STROKES = [
  { color: '#0072b2', dash: '7 2' },
  { color: '#009e73', dash: '1 1.5' },
  { color: '#d55e00', dash: '10 2 1.5 2' },
  { color: '#cc79a7', dash: '5 1.5 1 1.5 1 1.5' },
  { color: '#e69f00', dash: '14 4' },
  { color: '#56b4e9', dash: '1.5 4' },
] as const
const SAMPLE_STROKE = { color: '#1a1c22', dash: '' }
/** Room above the pieces for the heading and key. */
const NEST_KEY_MM = 26
/** Each size's label sits this much lower than the last, so none overlap. */
const NEST_LABEL_STEP_MM = 4.5
/** Each line of the check under the key. */
const NEST_CHECK_LINE_MM = 5

/**
 * A graded set as a nest: each piece once, every size's cut line drawn
 * over the others from the piece's own origin (the hem's centre, which
 * grading keeps fixed), each in its own stroke and labelled, with a key.
 * The sample size's sew line, grain and name are drawn as in `patternSvg`.
 * `check` (`gradedExport`): what grading couldn't keep true, under the key.
 */
export function patternNestSvg({
  sizes,
  title,
  sampleSize = DEFAULT_FIT_SIZE,
  allowances = ALLOWANCES,
  check,
  copyright,
}: {
  sizes: readonly SizedPieces[]
  title: string
  sampleSize?: string
  allowances?: Allowances
  check?: GradedCheck
  /** "© 2026 Ana, CC BY 4.0" (`exportCredit`). */
  copyright?: string
}) {
  const credit = creditParts({ copyright })
  const checkLines = check ? gradedCheckLines(check) : []
  const keyHeight = NEST_KEY_MM + checkLines.length * NEST_CHECK_LINE_MM
  const sample = sizes.find((set) => set.size === sampleSize) ?? sizes[0]
  const others = sizes.filter((set) => set !== sample)
  const strokeOf = (size: string) => (size === sample?.size ? SAMPLE_STROKE : NEST_STROKES[others.findIndex((set) => set.size === size) % NEST_STROKES.length]!)
  // Each piece laid out by its biggest extent across the sizes.
  const nested = (sample?.pieces ?? []).map((piece) => {
    const versions = sizes.flatMap((set) => {
      const version = set.pieces.find((entry) => entry.id === piece.id)
      return version ? [{ size: set.size, piece: version }] : []
    })
    const bounds = boundsOf(versions.map(({ piece: version }) => version.cutLine))
    return { piece, versions, box: { ...piece, bounds, widthMm: bounds.maxX - bounds.minX, heightMm: bounds.maxY - bounds.minY } }
  })
  const row = placePiecesInRow({ pieces: nested.map(({ box }) => box) })
  const width = row.width
  const height = row.height + keyHeight + sizes.length * NEST_LABEL_STEP_MM + 4

  const body = nested.map(({ piece, versions }, index) => {
    const at = { x: row.placed[index]!.x, y: row.placed[index]!.y + keyHeight }
    const cuts = versions
      .map(({ size, piece: version }, order) => {
        // Off the cut line's bottom-right corner.
        const corner = version.cutLine.reduce((best, point) => (point[0] - point[1] > best[0] - best[1] ? point : best))
        const [cx, cy] = toPage(corner, at)
        const slot = sizes.findIndex((set) => set.size === size)
        return (
          `<path class="cut s${slot}" data-size="${escapeXml(size)}" d="${pathOf(version.cutLine, at)}"/>` +
          `<text class="size-label s${slot}" data-size="${escapeXml(size)}" x="${round(cx + 3)}" y="${round(cy + 3 + order * NEST_LABEL_STEP_MM)}">${escapeXml(size)}</text>`
        )
      })
      .join('')
    const [labelX, labelY] = toPage([(piece.bounds.minX + piece.bounds.maxX) / 2, (piece.bounds.minY + piece.bounds.maxY) / 2], at)
    const [grainA, grainB] = piece.grain.map((point) => toPage(point, at))
    const name = `${piece.label}${piece.mirrored ? ' (mirrored)' : ''}`

    return [
      `<g id="piece-${escapeXml(piece.id)}" data-piece="${escapeXml(piece.id)}">`,
      `<title>${escapeXml(name)}</title>`,
      cuts,
      `<path class="sew" d="${pathOf(piece.sewLine, at)}"/>`,
      `<line class="grain" x1="${grainA![0]}" y1="${grainA![1]}" x2="${grainB![0]}" y2="${grainB![1]}" marker-start="url(#arrow)" marker-end="url(#arrow)"/>`,
      `<text class="name" x="${labelX}" y="${labelY}">${escapeXml(name)}</text>`,
      `<text class="cut-note" x="${labelX}" y="${round(labelY + 9)}" data-quantity="${piece.cut.quantity}">${escapeXml(piece.cut.note)}</text>`,
      `</g>`,
    ].join('')
  })

  const key = sizes
    .map((set, slot) => {
      // Room for "M (sample)" after its line.
      const x = MARGIN_MM + slot * 40
      const y = MARGIN_MM + 13
      const caption = set.size === sample?.size ? `${set.size} (sample)` : set.size
      return `<line class="cut s${slot}" x1="${x}" y1="${y}" x2="${x + 10}" y2="${y}"/><text class="key-label" x="${x + 12}" y="${round(y + 1.8)}">${escapeXml(caption)}</text>`
    })
    .join('')
  const checkText = checkLines
    .map((line, index) => `<text class="note check" data-check="failed" x="${MARGIN_MM}" y="${round(MARGIN_MM + 20 + index * NEST_CHECK_LINE_MM)}">${escapeXml(line)}</text>`)
    .join('')
  const sizeStyles = sizes
    .map((set, slot) => {
      const { color, dash } = strokeOf(set.size)
      const width = set.size === sample?.size ? 0.6 : 0.4
      return `.cut.s${slot}{stroke:${color};stroke-width:${width}${dash ? `;stroke-dasharray:${dash}` : ''}}.size-label.s${slot}{fill:${color}}`
    })
    .join('')
  const sizeList = sizes.map((set) => set.size)
  const name = title || 'Untitled design'

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${round(width)}mm" height="${round(height)}mm" viewBox="0 0 ${round(width)} ${round(height)}" data-sizes="${escapeXml(sizeList.join(' '))}">`,
    `<title>${escapeXml(name)}: graded pattern nest, ${escapeXml(sizeList.join(', '))}</title>`,
    `<desc>Millimetres, 1:1. Each piece's cut line in every size, nested from the hem's centre; the key gives each size's line. Dashed red: the sample size's sew line; the allowance is ${allowanceText(allowances)}. A graded draft from FLV's own grade rules, not a size standard: have a pattern maker check it before cutting.${credit.desc}</desc>`,
    ...credit.metadata,
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#1a1c22"/></marker></defs>`,
    `<style>.cut{fill:none}.sew{fill:none;stroke:#e0141f;stroke-width:0.3;stroke-dasharray:3 2}.grain{stroke:#1a1c22;stroke-width:0.35}text{font-family:Helvetica,Arial,sans-serif;fill:#1a1c22;text-anchor:middle}.name{font-size:8px;font-weight:600}.cut-note{font-size:6px;font-weight:600}.size-label{font-size:4px;font-weight:600;text-anchor:start}.key-label{font-size:5px;text-anchor:start}.heading{font-size:6px;font-weight:600;text-anchor:start}.note{font-size:4px;text-anchor:start}.check{fill:#b3000c;font-weight:600}${sizeStyles}</style>`,
    `<text class="heading" x="${MARGIN_MM}" y="${MARGIN_MM}">${escapeXml(`${name}: graded draft, ${sizeList[0] ?? ''} to ${sizeList[sizeList.length - 1] ?? ''}`)}</text>`,
    `<text class="note" x="${MARGIN_MM}" y="${MARGIN_MM + 5}">From FLV's own grade rules, not a size standard. Have a pattern maker check it before cutting.</text>`,
    `<g class="key">${key}${checkText}</g>`,
    ...body,
    `</svg>`,
    '',
  ].join('\n')
}
