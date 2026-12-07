import type { Point2 } from '../pattern/triangulate.ts'
import { SEAM_ALLOWANCE_MM, formatMm, type ExportPiece } from './pattern-pieces.ts'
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

export function patternSvg({
  pieces,
  title,
  allowance = SEAM_ALLOWANCE_MM,
}: {
  pieces: readonly ExportPiece[]
  title: string
  allowance?: number
}) {
  const { placed, width, height } = placePiecesInRow({ pieces })
  const body = placed.map(({ piece, x, y }) => {
    const at = { x, y }
    const [labelX, labelY] = toPage([(piece.bounds.minX + piece.bounds.maxX) / 2, (piece.bounds.minY + piece.bounds.maxY) / 2], at)
    const [grainA, grainB] = piece.grain.map((point) => toPage(point, at))
    const notches = piece.notches
      .map(({ at: point, out }) => {
        const [x1, y1] = toPage(point, at)
        const [x2, y2] = toPage([point[0] + out[0] * allowance, point[1] + out[1] * allowance], at)
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`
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
      ? `<text class="size" x="${labelX}" y="${round(labelY + 17)}">${escapeXml(`Sew onto ${piece.sewnOnto.label}: ${sewnEdgesText(piece.sewnOnto.edges)}`)}</text>` +
        `<text class="size" x="${labelX}" y="${round(labelY + 25)}" data-pocket-print="${piece.sewnOnto.print}">${escapeXml(pocketPrintText({ print: piece.sewnOnto.print, host: piece.sewnOnto.label }))}</text>`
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
      `<text class="size" x="${labelX}" y="${round(labelY + 9)}">${escapeXml(`${formatMm(piece.widthMm)} × ${formatMm(piece.heightMm)}`)}</text>`,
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
    `<desc>Millimetres, 1:1. Solid: cut line. Dashed: sew line, ${allowance} mm inside. Ticks: notches. Arrow: straight grain. Letters pair the edges sewn together. Dotted: where a pocket is sewn on. Ringed cross: a button.</desc>`,
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#1a1c22"/></marker></defs>`,
    `<style>.cut{fill:none;stroke:#1a1c22;stroke-width:0.5}.sew{fill:none;stroke:#e0141f;stroke-width:0.35;stroke-dasharray:3 2}.notch line{stroke:#1a1c22;stroke-width:0.5}.grain{stroke:#1a1c22;stroke-width:0.35}text{font-family:Helvetica,Arial,sans-serif;fill:#1a1c22;text-anchor:middle}.name{font-size:8px;font-weight:600}.size{font-size:5px}.seam text{font-size:5px;fill:#e0141f}.mark{fill:none;stroke:#1a1c22;stroke-width:0.35;stroke-dasharray:1 1.5}.button circle,.button line{fill:none;stroke:#1a1c22;stroke-width:0.35}</style>`,
    ...body,
    `</svg>`,
    '',
  ].join('\n')
}
