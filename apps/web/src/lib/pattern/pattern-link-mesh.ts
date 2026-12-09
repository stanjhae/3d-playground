import type { DrapedMesh } from '../cloth/drape-job.ts'
import { type FlatOutline, flattenOutline } from './bezier.ts'
import { expandPieces } from './mirror.ts'
import { type CanonicalPattern, seamSides } from './pattern-document.ts'
import type { PatternLink } from './pattern-link.ts'
import { flapPieceId, pocketPieceId } from './trim-cloth.ts'
import type { Point2 } from './triangulate.ts'

/**
 * Where a pattern link lands on the draped mesh. Every vertex keeps its
 * piece and its flat position on it, and each piece is meshed on its own
 * (its own UV island, `pattern-uv.ts`), so this is a lookup, not a search:
 * a piece is its vertices; a seam or an edge is the vertices lying on its
 * run of the flattened outline, and the triangles touching them.
 */

type LinkMesh = Pick<DrapedMesh, 'flat' | 'pieceOf' | 'pieceIds' | 'indices'>

/** Flat positions are stored to 0.1 mm; a seam's samples lie on its outline. */
const ON_RUN_MM = 0.75

/** The flattened outline from corner `start` to corner `end`, counter-clockwise, ends included. */
function between(flat: FlatOutline, start: number, end: number): Point2[] {
  const first = flat.corners[start]!
  const last = flat.corners[end]!
  const out: Point2[] = []

  for (let i = first; ; i = (i + 1) % flat.points.length) {
    out.push(flat.points[i]!)

    if (i === last && out.length > 1) {
      break
    }
  }

  return out
}

function distanceToRun(x: number, y: number, run: readonly Point2[]) {
  let best = Infinity

  for (let i = 1; i < run.length; i += 1) {
    const [ax, ay] = run[i - 1]!
    const [bx, by] = run[i]!
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t))
  }

  return best
}

/** The runs of flattened outline a link covers, by piece id (a piece's own link has none). */
function linkRuns({ pattern, link }: { pattern: CanonicalPattern; link: PatternLink }): { pieceId: string; run: Point2[] }[] {
  const pieces = new Map(expandPieces({ pattern }).map((piece) => [piece.id, piece]))
  const runOf = (pieceId: string, from: number, to: number) => {
    const piece = pieces.get(pieceId)
    return piece ? { pieceId, run: between(flattenOutline({ outline: piece.outline }), from, to) } : null
  }

  if (link.kind === 'edge') {
    const count = pieces.get(link.pieceId)?.outline.length ?? 0
    const run = count > 0 ? runOf(link.pieceId, link.index % count, (link.index + 1) % count) : null
    return run ? [run] : []
  }

  if (link.kind === 'seam') {
    const seam = pattern.seams.find((entry) => entry.id === link.seamId)

    return (seam ? seamSides(seam) : []).flatMap(({ side }) => {
      const ids = pieces.get(side.piece)?.outline.map((point) => point.id) ?? []
      const run = runOf(side.piece, ids.indexOf(side.from), ids.indexOf(side.to))
      return run && ids.includes(side.from) && ids.includes(side.to) ? [run] : []
    })
  }

  return []
}

/** How far into the cloth a seam's or an edge's highlight fades out, millimetres: about one mesh row. */
export const LINK_BAND_MM = 30

export type LinkHighlight = {
  /** The triangles to draw, as vertex index triples (an index buffer over the draped mesh). */
  triangles: Uint32Array
  /** Per vertex, how strongly it's lit, 0–1: a whole piece at 1; a seam fading out from its run. */
  weight: Float32Array
}

/**
 * What a link lights on the draped mesh: every triangle of a piece; or, for
 * a seam (both its sides) or an edge, a band along its run that fades out
 * over `LINK_BAND_MM` of flat cloth, so it reads as a line on the garment.
 */
export function linkHighlight({ mesh, pattern, link }: { mesh: LinkMesh; pattern: CanonicalPattern; link: PatternLink }): LinkHighlight {
  const { indices, pieceOf, pieceIds, flat } = mesh
  const weight = new Float32Array(pieceOf.length)

  if (link.kind === 'piece') {
    const piece = pieceIds.indexOf(link.pieceId)

    for (let v = 0; v < pieceOf.length; v += 1) {
      if (piece >= 0 && pieceOf[v] === piece) weight[v] = 1
    }
  } else {
    const runs = linkRuns({ pattern, link }).map(({ pieceId, run }) => ({ piece: pieceIds.indexOf(pieceId), run }))

    for (let v = 0; v < pieceOf.length; v += 1) {
      for (const { piece, run } of runs) {
        if (piece !== pieceOf[v]) continue
        // On the run (stored to 0.1 mm) is full; past it, fading out.
        const distance = Math.max(0, distanceToRun(flat[v * 2]!, flat[v * 2 + 1]!, run) - ON_RUN_MM)
        weight[v] = Math.max(weight[v]!, 1 - distance / LINK_BAND_MM)
      }
    }
  }

  const out: number[] = []

  for (let t = 0; t < indices.length; t += 3) {
    if (weight[indices[t]!]! > 0 || weight[indices[t + 1]!]! > 0 || weight[indices[t + 2]!]! > 0) {
      out.push(indices[t]!, indices[t + 1]!, indices[t + 2]!)
    }
  }

  return { triangles: Uint32Array.from(out), weight }
}

/** The triangles a link lights (`linkHighlight`'s, without the weights). */
export function linkTriangles(args: { mesh: LinkMesh; pattern: CanonicalPattern; link: PatternLink }): Uint32Array {
  return linkHighlight(args).triangles
}

/**
 * The pattern piece a tapped vertex belongs to, as the editor knows it: a
 * pocket is picked as the piece it's sewn on.
 */
export function pieceAtVertex({ mesh, pattern, vertex }: { mesh: Pick<DrapedMesh, 'pieceOf' | 'pieceIds'>; pattern: CanonicalPattern; vertex: number }): string | null {
  const id = mesh.pieceIds[mesh.pieceOf[vertex] ?? -1]

  if (!id) {
    return null
  }

  return trimHost({ pattern, pieceId: id }) ?? id
}

/** The piece a pocket or its flap (`pocket:<id>`, `flap:<id>`) is sewn on; undefined for any other piece. */
export function trimHost({ pattern, pieceId }: { pattern: CanonicalPattern; pieceId: string }): string | undefined {
  const pocket = (pattern.trims?.pockets ?? []).find((entry) => pieceId === pocketPieceId(entry.id) || pieceId === flapPieceId(entry.id))
  return pocket?.piece
}
