import type { DesignDocument, PanelId } from './design-document'
import { PRINT_SPACES } from './print-space.gen'

/**
 * A model's print space (collaborator point 8, 6 Dec): one shared frame,
 * in metres, that every panel's atlas pixels are placed in, so a check,
 * stripe or fill drawn there meets itself across the side and shoulder
 * seams and has the same scale on every panel, as a print cut from one
 * length of fabric does. Measured from each model's mesh by
 * `scripts/build-print-space.mjs`.
 *
 * Across (`x`) is where a point is on the wearer, toward their left, as
 * seen from the front; the back is mirrored into the same frame (the
 * template's `renderMirrorX`), so the front's and back's seams share it.
 * Up (`y`) is height up the garment from the front's lowest point.
 */
export type PrintSpaceTable = {
  /** Metres of cloth per atlas width; every template lays its panels out at one scale. */
  metresPerUv: number
  panels: Partial<
    Record<
      PanelId,
      {
        /** Rendered mirrored (the back): its across runs the other way. */
        mirror?: true
        /** Its pieces up the rectangle: [vMin, vMax, height offset in metres], bottom first. */
        pieces: ReadonlyArray<readonly [number, number, number]>
        /**
         * Per row band, bottom first: across = k × raw + c, the small stretch
         * and shift that puts the seams on the other side's. Absent: none.
         */
        k?: readonly number[]
        c?: readonly number[]
        /**
         * Per row band, where the side seams are across (metres): toward the
         * wearer's right, then left. Null where the band has none (an
         * armhole). Absent on panels with no side seams (a sleeve). The
         * right is absent where it is the left's mirror (most garments).
         */
        seamLeft?: ReadonlyArray<number | null>
        seamRight?: ReadonlyArray<number | null>
      }
    >
  >
}

/**
 * One atlas row of a panel in print space: y, and x at a column as
 * `x0 + dx × column`; and where its side seams are across, if it has them.
 */
export type PrintRow = { y: number; x0: number; dx: number; seams: readonly [number | null, number | null] }

export type PanelPrintSpace = {
  /** Metres of cloth per atlas pixel. */
  metresPerPixel: number
  /** Where the panel's rectangle is mirrored (the back). */
  mirror: boolean
  row: (row: number) => PrintRow
}

/**
 * The print space of a document's model, if it has one. Pattern mode drapes
 * its own pieces with their own print UVs, so it keeps per-panel drawing.
 */
export function printSpaceTable({ document }: { document: Pick<DesignDocument, 'modelSrc' | 'pattern'> }): PrintSpaceTable | null {
  if (!document.modelSrc || document.pattern) {
    return null
  }

  return PRINT_SPACES[document.modelSrc] ?? null
}

/** Linear between band centres, held flat past the first and last. */
function bandValue({ values, t }: { values: readonly number[]; t: number }) {
  const at = Math.min(values.length - 1, Math.max(0, t * values.length - 0.5))
  const below = Math.floor(at)
  const above = Math.min(values.length - 1, below + 1)
  return values[below]! + (values[above]! - values[below]!) * (at - below)
}

/** The band's own value, or the blend of two known neighbours; null past a gap. */
function seamValue({ values, t }: { values: ReadonlyArray<number | null> | undefined; t: number }) {
  if (!values) {
    return null
  }

  const at = Math.min(values.length - 1, Math.max(0, t * values.length - 0.5))
  const below = values[Math.floor(at)]
  const above = values[Math.min(values.length - 1, Math.floor(at) + 1)]

  if (below === null || below === undefined || above === null || above === undefined) {
    return values[Math.min(values.length - 1, Math.max(0, Math.floor(t * values.length)))] ?? null
  }

  return below + (above - below) * (at - Math.floor(at))
}

/**
 * A panel's atlas pixels in print space, for an atlas `width` × `height`
 * holding the panel at `rect` (UV, v up). Null when the table doesn't
 * measure that panel.
 */
export function panelPrintSpace({
  table,
  panel,
  rect,
  width,
  height,
}: {
  table: PrintSpaceTable
  panel: PanelId
  rect: { u0: number; v0: number; u1: number; v1: number }
  width: number
  height: number
}): PanelPrintSpace | null {
  const entry = table.panels[panel]

  if (!entry || entry.pieces.length === 0) {
    return null
  }

  const { metresPerUv } = table
  const mirror = entry.mirror === true
  const sign = mirror ? -1 : 1
  const centre = (rect.u0 + rect.u1) / 2
  // Across before the seam fit: metres from the rectangle's middle, toward the wearer's left.
  const rawDx = (sign * metresPerUv) / width
  const rawX0 = sign * (0.5 / width - centre) * metresPerUv
  const { pieces, k, c, seamLeft } = entry
  const seamRight = entry.seamRight ?? seamLeft?.map((left) => (left === null ? null : -left))

  return {
    metresPerPixel: metresPerUv / width,
    mirror,
    row: (row) => {
      const v = 1 - (row + 0.5) / height
      // The piece this row is in, or the nearest (rows between pieces print nothing).
      let piece = pieces[0]!
      let distance = Infinity
      for (const candidate of pieces) {
        const away = v < candidate[0] ? candidate[0] - v : v > candidate[1] ? v - candidate[1] : 0
        if (away < distance) {
          piece = candidate
          distance = away
        }
      }
      const y = v * metresPerUv + piece[2]
      const t = (v - rect.v0) / Math.max(1e-9, rect.v1 - rect.v0)
      const kRow = k ? bandValue({ values: k, t }) : 1
      const cRow = c ? bandValue({ values: c, t }) : 0

      return {
        y,
        x0: kRow * rawX0 + cRow,
        dx: kRow * rawDx,
        seams: [seamValue({ values: seamLeft, t }), seamValue({ values: seamRight, t })] as const,
      }
    },
  }
}
