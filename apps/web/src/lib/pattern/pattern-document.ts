/**
 * The `pattern` block of a canonical document (pattern v1): the garment as
 * flat sewing-pattern pieces with seams between them. A design stores one
 * only when it uses Pattern mode; the 3D garment is then the pieces sewn
 * and draped on the body, and prints follow the pieces (docs/canonical-document.md).
 *
 * Units are whole millimetres in each piece's own flat frame, y up. Outlines
 * run counter-clockwise and are cubic Béziers: a point's `hi`/`ho` are its
 * incoming and outgoing handles, as offsets from the point; a point without
 * them meets its neighbours in straight lines.
 *
 * This file only checks shape and references. Whether a pattern can be sewn
 * (a simple outline, matching seam lengths) is `validate-geometry.ts`.
 */

export const PATTERN_VERSION = 1

/**
 * How many millimetres one unit of fabric UV covers: Pattern mode lays its
 * fabric UVs at this scale (`pattern-scene.ts`), and an imported fabric
 * scales its repeat by it (`fabric-import/custom-fabric.ts`). Here, not in
 * the scene, so the document's validator can read it without three.js.
 */
export const FABRIC_REPEAT_MM = 400

export const PATTERN_LIMITS = {
  pieces: 24,
  pointsPerPiece: 64,
  seams: 48,
  /** Any coordinate or handle, in millimetres. */
  coordinate: 3000,
  idLength: 40,
  labelLength: 40,
  /** Point ids a role may name. */
  roleIds: 16,
  /** Cut-outs in one piece, and the points around each. */
  holesPerPiece: 4,
  pointsPerHole: { min: 3, max: 32 },
  /** Ease a seam may gather in, millimetres (`PatternSeam.ease`). */
  easeMm: { min: 1, max: 400 },
  /** Further sides one edge may be sewn to (`PatternSeam.chain`): a collar to the back and both fronts. */
  chainSides: 5,
} as const

export const PATTERN_POINT_KINDS = ['c', 's'] as const
export const PATTERN_ROLES = ['hem', 'neck', 'side', 'cuff', 'shoulder', 'waist', 'armhole', 'center', 'hood'] as const
export const PATTERN_ANCHORS = [
  'front',
  'back',
  'side-left',
  'side-right',
  'arm-left',
  'arm-right',
  'neck',
  'head',
  'hip-front',
  'hip-back',
  'leg-left',
  'leg-right',
] as const
export const PATTERN_WRAPS = ['plane', 'cylinder'] as const
export const PATTERN_FABRICS = [
  'jersey',
  'woven',
  'fleece',
  'denim',
  'satin',
  'firm',
  'linen',
  'chiffon',
  'canvas',
  'wool',
  // Fabric-reader M6.
  'velvet',
  'corduroy',
  'tweed',
  'organza',
  'crepe',
] as const
export const PATTERN_SEAM_KINDS = ['sew', 'ease'] as const

/**
 * Trims (`pattern.trims`): patch pockets sewn onto a piece, buttons, and a
 * rib collar. Optional, and absent on every pattern without them, so those
 * hash and drape exactly as before. Read and written behind `VITE_FLP_TRIMS`
 * (`lib/studio-flags.ts`); a release without the flag still reads them.
 */
export const PATTERN_TRIM_LIMITS = {
  pockets: 2,
  buttons: 8,
  /** A pocket's width and height, millimetres. */
  pocketMm: { min: 60, max: 300 },
  /** The radius of a pocket's bottom corners. */
  pocketRadiusMm: { min: 0, max: 60 },
  /** How far a pocket's flap hangs down from where it's sewn. */
  flapMm: { min: 30, max: 100 },
  /** A button's diameter. */
  buttonMm: { min: 10, max: 30 },
  /** How tall the rib collar stands. */
  collarMm: { min: 10, max: 40 },
  /** How deep ribbed cuffs or a ribbed hem band run, from the seam to the edge. */
  bandMm: { min: 20, max: 120 },
} as const

export const POCKET_EDGES = ['top', 'right', 'bottom', 'left'] as const
export const COLLAR_STYLES = ['rib'] as const

/**
 * What a pocket's print is: `matched` (the default, so it is left out)
 * carries its host's print as if cut from the same spot, so the print runs
 * on across the pocket; `own` gives the pocket its own placement of the
 * host panel's print, the whole of it scaled to cover the pocket; `plain` has none.
 */
export const POCKET_PRINTS = ['matched', 'own', 'plain'] as const
export type PocketPrint = (typeof POCKET_PRINTS)[number]

export type PocketEdge = (typeof POCKET_EDGES)[number]

/**
 * A patch pocket: a rectangle with rounded bottom corners, drawn in its
 * host piece's own frame (millimetres, y up, centred on `x`, `y`). Its
 * `sewn` edges are stitched onto the host; the rest stay open (the mouth).
 * Two or three edges, in `POCKET_EDGES` order. `print` is left out when
 * it is `matched` (`POCKET_PRINTS`).
 */
export type PatternPocket = { id: string; piece: string; x: number; y: number; w: number; h: number; r?: number; sewn: PocketEdge[]; print?: Exclude<PocketPrint, 'matched'>; flap?: PocketFlap }

/**
 * A flap over a pocket's open top: a piece sewn along its own top edge
 * just above the pocket's mouth, hanging `h` millimetres down over it.
 * `button` puts a button through flap and pocket (left out when there's
 * none). Only on a pocket open at the top.
 */
export type PocketFlap = { h: number; button?: true }

/** A button at a point on a piece (its own frame), `size` millimetres across. */
export type PatternButton = { id: string; piece: string; x: number; y: number; size: number }

export type PatternCollar = { style: (typeof COLLAR_STYLES)[number]; height: number }

/**
 * Ribbed cuffs or a ribbed hem band, knitted onto the draped sleeve ends or
 * hem: `height` millimetres deep, in its own colour or (left out) the
 * garment's. Swept onto the drape's open edges, not draped with it.
 */
export type PatternBand = { height: number; color?: `#${string}` }

/** Each list is left out when empty, and the block when it has nothing. */
export type PatternTrims = { pockets?: PatternPocket[]; buttons?: PatternButton[]; collar?: PatternCollar; cuffs?: PatternBand; hem?: PatternBand }

export type PatternRole = (typeof PATTERN_ROLES)[number]
export type PatternAnchor = (typeof PATTERN_ANCHORS)[number]
export type PatternFabric = (typeof PATTERN_FABRICS)[number]

type Pair = [number, number]

export type PatternPoint = {
  id: string
  x: number
  y: number
  /** Corner (handles move apart) or smooth (handles stay in line). Default corner. */
  k?: (typeof PATTERN_POINT_KINDS)[number]
  hi?: Pair
  ho?: Pair
}

export type PatternPlacement = {
  anchor: PatternAnchor
  wrap: (typeof PATTERN_WRAPS)[number]
  /** Millimetres from the anchor, before the drape. */
  offset: [number, number, number]
  /** Degrees about the anchor's facing. */
  rot: number
}

type PieceCommon = {
  id: string
  /** The print panel this piece takes its artwork from. */
  panel: string
  label: string
  /** Where the piece's (0, 0) sits in its panel's frame, millimetres. */
  panelOrigin: Pair
  roles?: Partial<Record<PatternRole, string[]>>
  place: PatternPlacement
  fabric?: PatternFabric
}

/**
 * A piece drawn in full, or the mirror image of another (a left sleeve of
 * the right). A drawn piece may have cut-outs: `holes`, each a closed ring
 * of points in the piece's frame, run clockwise. Seams and roles name
 * outline points only. A mirror takes its source's holes, so it has none
 * of its own. Read since pattern-reader R; written since C2 (the `cutout`
 * op and the editor).
 */
export type PatternPiece =
  | (PieceCommon & { outline: PatternPoint[]; holes?: PatternPoint[][]; mirrorOf?: undefined })
  | (PieceCommon & { mirrorOf: string; outline?: undefined; holes?: undefined })

export type PatternSeamSide = { piece: string; from: string; to: string }

/**
 * `a` and `b` each run counter-clockwise on their piece from `from` to `to`; `a.from` meets `b.to`.
 *
 * Two optional fields (pattern build, behind `VITE_FLP_PATTERN_BUILD`), left
 * out when unused so every older seam hashes and drapes as before:
 * - `chain`: more sides sewn after `b`, in order, so one edge (`a`, a collar's
 *   or a waistband's) is sewn along several (the back neck, then the front's).
 *   `b` and the chain make one run, each part counter-clockwise on its piece;
 *   `a` runs against it, so `a.from` meets the last part's `to` and `a.to`
 *   meets `b.from`.
 * - `ease`: millimetres the longer side is deliberately longer by, gathered
 *   in as it's sewn. Only on an `ease` seam. The cloth lets that side bunch
 *   (`build-cloth.ts`) instead of stretching the shorter one.
 */
export type PatternSeam = {
  id: string
  a: PatternSeamSide
  b: PatternSeamSide
  kind: (typeof PATTERN_SEAM_KINDS)[number]
  chain?: PatternSeamSide[]
  ease?: number
}

/** Every side of a seam with its name: `a`, `b`, then each chained side as `c0`, `c1`, … */
export function seamSides(seam: PatternSeam): { name: string; side: PatternSeamSide }[] {
  return [{ name: 'a', side: seam.a }, { name: 'b', side: seam.b }, ...(seam.chain ?? []).map((side, index) => ({ name: `c${index}`, side }))]
}

export type CanonicalPattern = {
  v: typeof PATTERN_VERSION
  /** The pattern template this one started from. */
  basis: { templateId: string; templateVersion: number; patternVersion: number }
  pieces: PatternPiece[]
  seams: PatternSeam[]
  trims?: PatternTrims
}

type Report = (path: string, message: string) => void

const ID_PATTERN = /^[A-Za-z0-9_-]+$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype
}

function record(report: Report, value: unknown, path: string, required: readonly string[], optional: readonly string[] = []) {
  if (!isRecord(value)) {
    report(path, 'expected an object')
    return null
  }

  const allowed = new Set([...required, ...optional])

  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      report(`${path}.${key}`, 'unknown field')
    }
  }

  for (const key of required) {
    if (!(key in value)) {
      report(`${path}.${key}`, 'required')
    }
  }

  return value
}

function integer(report: Report, value: unknown, path: string, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    report(path, 'expected an integer')
    return false
  }

  if (value < min || value > max) {
    report(path, `out of range [${min}, ${max}]`)
    return false
  }

  return true
}

function coordinate(report: Report, value: unknown, path: string) {
  return integer(report, value, path, -PATTERN_LIMITS.coordinate, PATTERN_LIMITS.coordinate)
}

function pair(report: Report, value: unknown, path: string) {
  if (!Array.isArray(value) || value.length !== 2) {
    report(path, 'expected [x, y]')
    return
  }

  coordinate(report, value[0], `${path}[0]`)
  coordinate(report, value[1], `${path}[1]`)
}

function oneOf(report: Report, value: unknown, path: string, options: readonly string[]) {
  if (typeof value !== 'string' || !options.includes(value)) {
    report(path, `expected one of ${options.join(', ')}`)
    return false
  }

  return true
}

function id(report: Report, value: unknown, path: string, seen?: Set<string>) {
  if (typeof value !== 'string' || value.length === 0 || value.length > PATTERN_LIMITS.idLength || !ID_PATTERN.test(value)) {
    report(path, 'expected a stable id')
    return false
  }

  if (seen) {
    if (seen.has(value)) {
      report(path, `duplicate id ${value}`)
      return false
    }

    seen.add(value)
  }

  return true
}

function array(report: Report, value: unknown, path: string, min: number, max: number): unknown[] | null {
  if (!Array.isArray(value)) {
    report(path, 'expected an array')
    return null
  }

  if (value.length < min) {
    report(path, `fewer than ${min} items`)
    return null
  }

  if (value.length > max) {
    report(path, `more than ${max} items`)
    return null
  }

  return value
}

function checkPoint(report: Report, value: unknown, path: string, seen: Set<string>) {
  const point = record(report, value, path, ['id', 'x', 'y'], ['k', 'hi', 'ho'])

  if (!point) {
    return
  }

  id(report, point.id, `${path}.id`, seen)
  coordinate(report, point.x, `${path}.x`)
  coordinate(report, point.y, `${path}.y`)

  if ('k' in point) {
    // Corner is the default, so only "smooth" is written.
    if (point.k === 'c') {
      report(`${path}.k`, 'corner is the default; leave it out')
    } else {
      oneOf(report, point.k, `${path}.k`, PATTERN_POINT_KINDS)
    }
  }

  for (const handle of ['hi', 'ho'] as const) {
    if (handle in point) {
      pair(report, point[handle], `${path}.${handle}`)
    }
  }
}

function checkPlacement(report: Report, value: unknown, path: string) {
  const place = record(report, value, path, ['anchor', 'wrap', 'offset', 'rot'])

  if (!place) {
    return
  }

  oneOf(report, place.anchor, `${path}.anchor`, PATTERN_ANCHORS)
  oneOf(report, place.wrap, `${path}.wrap`, PATTERN_WRAPS)

  if (!Array.isArray(place.offset) || place.offset.length !== 3) {
    report(`${path}.offset`, 'expected [x, y, z]')
  } else {
    place.offset.forEach((entry, index) => coordinate(report, entry, `${path}.offset[${index}]`))
  }

  integer(report, place.rot, `${path}.rot`, -180, 180)
}

/**
 * Checks a pattern block, reporting each problem through `report`. `panels`
 * are the document's print panels; `templateId` its template.
 */
export function checkPattern({
  value,
  path,
  panels,
  templateId,
  report,
}: {
  value: unknown
  path: string
  panels: readonly string[]
  templateId: unknown
  report: Report
}) {
  const pattern = record(report, value, path, ['v', 'basis', 'pieces', 'seams'], ['trims'])

  if (!pattern) {
    return
  }

  if (pattern.v !== PATTERN_VERSION) {
    report(`${path}.v`, `expected ${PATTERN_VERSION}`)
  }

  const basis = record(report, pattern.basis, `${path}.basis`, ['templateId', 'templateVersion', 'patternVersion'])

  if (basis) {
    if (typeof basis.templateId !== 'string' || basis.templateId !== templateId) {
      report(`${path}.basis.templateId`, "expected the document's template")
    }

    integer(report, basis.templateVersion, `${path}.basis.templateVersion`, 1, 999)
    integer(report, basis.patternVersion, `${path}.basis.patternVersion`, 1, 999)
  }

  const pieceIds = new Set<string>()
  /**
   * Piece id → its point ids (a mirrored piece shares its source's), or
   * null when the piece is already reported and its points can't be known.
   */
  const pointIds = new Map<string, Set<string> | null>()
  const mirrors: { path: string; piece: string; source: unknown }[] = []
  const pieces = array(report, pattern.pieces, `${path}.pieces`, 1, PATTERN_LIMITS.pieces)

  pieces?.forEach((value, index) => {
    const piecePath = `${path}.pieces[${index}]`
    const piece = record(report, value, piecePath, ['id', 'panel', 'label', 'panelOrigin', 'place'], ['outline', 'mirrorOf', 'roles', 'fabric', 'holes'])

    if (!piece) {
      return
    }

    const named = id(report, piece.id, `${piecePath}.id`, pieceIds)
    oneOf(report, piece.panel, `${piecePath}.panel`, panels)

    if (typeof piece.label !== 'string' || piece.label.trim().length === 0 || piece.label.length > PATTERN_LIMITS.labelLength) {
      report(`${piecePath}.label`, `expected 1 to ${PATTERN_LIMITS.labelLength} characters`)
    }

    pair(report, piece.panelOrigin, `${piecePath}.panelOrigin`)
    checkPlacement(report, piece.place, `${piecePath}.place`)

    if ('fabric' in piece) {
      oneOf(report, piece.fabric, `${piecePath}.fabric`, PATTERN_FABRICS)
    }

    let points: Set<string> | null = new Set<string>()

    if (('outline' in piece) === ('mirrorOf' in piece)) {
      report(piecePath, 'expected an outline or mirrorOf, not both')
      points = null
    } else if ('outline' in piece) {
      const outline = array(report, piece.outline, `${piecePath}.outline`, 3, PATTERN_LIMITS.pointsPerPiece)
      const drawn = points
      outline?.forEach((point, pointIndex) => checkPoint(report, point, `${piecePath}.outline[${pointIndex}]`, drawn))
    } else {
      mirrors.push({ path: `${piecePath}.mirrorOf`, piece: String(piece.id), source: piece.mirrorOf })
    }

    if ('holes' in piece) {
      if ('mirrorOf' in piece) {
        report(`${piecePath}.holes`, 'a mirrored piece takes its source\'s holes')
      } else {
        // Hole point ids are unique within the piece, outline included, but
        // only outline points can carry a seam or a role.
        const seen = new Set(points ?? [])
        const holes = array(report, piece.holes, `${piecePath}.holes`, 1, PATTERN_LIMITS.holesPerPiece)
        holes?.forEach((hole, holeIndex) => {
          const holePath = `${piecePath}.holes[${holeIndex}]`
          const ring = array(report, hole, holePath, PATTERN_LIMITS.pointsPerHole.min, PATTERN_LIMITS.pointsPerHole.max)
          ring?.forEach((point, pointIndex) => checkPoint(report, point, `${holePath}[${pointIndex}]`, seen))
        })
      }
    }

    if (named) {
      pointIds.set(piece.id as string, points)
    }

    if ('roles' in piece) {
      const roles = record(report, piece.roles, `${piecePath}.roles`, [], PATTERN_ROLES)

      for (const [role, ids] of Object.entries(roles ?? {})) {
        const list = array(report, ids, `${piecePath}.roles.${role}`, 1, PATTERN_LIMITS.roleIds)
        list?.forEach((pointId, idIndex) => id(report, pointId, `${piecePath}.roles.${role}[${idIndex}]`))
      }
    }
  })

  // A mirror copies a drawn piece; a mirror of a mirror isn't allowed.
  for (const mirror of mirrors) {
    const source = pieces?.find((piece) => isRecord(piece) && piece.id === mirror.source) as Record<string, unknown> | undefined

    if (!source || !('outline' in source) || 'mirrorOf' in source || mirror.source === mirror.piece) {
      report(mirror.path, 'expected the id of a drawn piece')
      pointIds.set(mirror.piece, null)
      continue
    }

    pointIds.set(mirror.piece, pointIds.get(String(mirror.source)) ?? null)
  }

  // Roles name the piece's own points.
  pieces?.forEach((value, index) => {
    if (!isRecord(value) || !isRecord(value.roles) || typeof value.id !== 'string') {
      return
    }

    const points = pointIds.get(value.id)

    for (const [role, ids] of Object.entries(value.roles)) {
      if (Array.isArray(ids)) {
        ids.forEach((pointId, idIndex) => {
          if (points && typeof pointId === 'string' && !points.has(pointId)) {
            report(`${path}.pieces[${index}].roles.${role}[${idIndex}]`, 'not a point on this piece')
          }
        })
      }
    }
  })

  const seamIds = new Set<string>()
  const seams = array(report, pattern.seams, `${path}.seams`, 0, PATTERN_LIMITS.seams)

  seams?.forEach((value, index) => {
    const seamPath = `${path}.seams[${index}]`
    const seam = record(report, value, seamPath, ['id', 'a', 'b', 'kind'], ['chain', 'ease'])

    if (!seam) {
      return
    }

    id(report, seam.id, `${seamPath}.id`, seamIds)
    oneOf(report, seam.kind, `${seamPath}.kind`, PATTERN_SEAM_KINDS)
    const sides: string[] = []
    const named: { path: string; value: unknown }[] = [
      { path: `${seamPath}.a`, value: seam.a },
      { path: `${seamPath}.b`, value: seam.b },
    ]

    if ('ease' in seam) {
      if (integer(report, seam.ease, `${seamPath}.ease`, PATTERN_LIMITS.easeMm.min, PATTERN_LIMITS.easeMm.max) && seam.kind !== 'ease') {
        report(`${seamPath}.ease`, 'only an ease seam gathers')
      }
    }

    if ('chain' in seam) {
      const chain = array(report, seam.chain, `${seamPath}.chain`, 1, PATTERN_LIMITS.chainSides)
      chain?.forEach((side, sideIndex) => named.push({ path: `${seamPath}.chain[${sideIndex}]`, value: side }))
    }

    for (const { path: sidePath, value: sideValue } of named) {
      const side = record(report, sideValue, sidePath, ['piece', 'from', 'to'])

      if (!side) {
        continue
      }

      const points = typeof side.piece === 'string' ? pointIds.get(side.piece) : undefined

      if (points === undefined) {
        report(`${sidePath}.piece`, 'not a piece in this pattern')
        continue
      }

      // The piece itself is already reported.
      if (points === null) {
        continue
      }

      for (const end of ['from', 'to'] as const) {
        if (typeof side[end] !== 'string' || !points.has(side[end])) {
          report(`${sidePath}.${end}`, 'not a point on this piece')
        }
      }

      if (side.from === side.to) {
        report(sidePath, 'a seam runs between two different points')
      }

      sides.push(`${String(side.piece)}:${String(side.from)}:${String(side.to)}`)
    }

    if (new Set(sides).size < sides.length) {
      report(seamPath, 'a seam joins two different edges')
    }
  })

  if ('trims' in pattern) {
    checkTrims({ report, value: pattern.trims, path: `${path}.trims`, pieces: new Set(pointIds.keys()) })
  }
}

/**
 * The trims block's shape and references: whether each trim fits its
 * piece is `validate-geometry.ts`.
 */
function checkTrims({ report, value, path, pieces }: { report: Report; value: unknown; path: string; pieces: ReadonlySet<string> }) {
  const trims = record(report, value, path, [], ['pockets', 'buttons', 'collar', 'cuffs', 'hem'])

  if (!trims) {
    return
  }

  if (Object.keys(trims).length === 0) {
    report(path, 'no trims; leave it out')
  }

  const ids = new Set<string>()
  const size = (entry: unknown, entryPath: string, { min, max }: { min: number; max: number }) => integer(report, entry, entryPath, min, max)
  const host = (entry: unknown, entryPath: string) => {
    if (typeof entry !== 'string' || !pieces.has(entry)) {
      report(entryPath, 'not a piece in this pattern')
    }
  }

  if ('pockets' in trims) {
    const pockets = array(report, trims.pockets, `${path}.pockets`, 1, PATTERN_TRIM_LIMITS.pockets)
    pockets?.forEach((entry, index) => {
      const pocketPath = `${path}.pockets[${index}]`
      const pocket = record(report, entry, pocketPath, ['id', 'piece', 'x', 'y', 'w', 'h', 'sewn'], ['r', 'print', 'flap'])

      if (!pocket) {
        return
      }

      id(report, pocket.id, `${pocketPath}.id`, ids)
      host(pocket.piece, `${pocketPath}.piece`)
      coordinate(report, pocket.x, `${pocketPath}.x`)
      coordinate(report, pocket.y, `${pocketPath}.y`)
      const w = size(pocket.w, `${pocketPath}.w`, PATTERN_TRIM_LIMITS.pocketMm)
      const h = size(pocket.h, `${pocketPath}.h`, PATTERN_TRIM_LIMITS.pocketMm)

      if ('r' in pocket && size(pocket.r, `${pocketPath}.r`, PATTERN_TRIM_LIMITS.pocketRadiusMm) && w && h) {
        if ((pocket.r as number) * 2 > Math.min(pocket.w as number, pocket.h as number)) {
          report(`${pocketPath}.r`, 'more than half the pocket')
        }
      }

      // `matched` is the default, so it is never stored.
      if ('print' in pocket) {
        oneOf(report, pocket.print, `${pocketPath}.print`, POCKET_PRINTS.filter((print) => print !== 'matched'))
      }

      // A pocket is sewn on two or three sides and open on the rest, in order.
      const sewn = array(report, pocket.sewn, `${pocketPath}.sewn`, 2, 3)

      if (sewn) {
        sewn.forEach((edge, edgeIndex) => oneOf(report, edge, `${pocketPath}.sewn[${edgeIndex}]`, POCKET_EDGES))
        const order = sewn.map((edge) => POCKET_EDGES.indexOf(edge as PocketEdge))

        if (order.some((at, k) => k > 0 && at <= order[k - 1]!)) {
          report(`${pocketPath}.sewn`, `expected distinct edges in the order ${POCKET_EDGES.join(', ')}`)
        }
      }

      if ('flap' in pocket) {
        const flap = record(report, pocket.flap, `${pocketPath}.flap`, ['h'], ['button'])

        if (flap) {
          const fh = size(flap.h, `${pocketPath}.flap.h`, PATTERN_TRIM_LIMITS.flapMm)

          if (fh && h && (flap.h as number) > (pocket.h as number)) {
            report(`${pocketPath}.flap.h`, 'longer than the pocket')
          }

          if ('button' in flap && flap.button !== true) {
            report(`${pocketPath}.flap.button`, 'expected true, or leave it out')
          }

          if (Array.isArray(pocket.sewn) && pocket.sewn.includes('top')) {
            report(`${pocketPath}.flap`, 'a flap needs the pocket open at the top')
          }
        }
      }
    })
  }

  if ('buttons' in trims) {
    const buttons = array(report, trims.buttons, `${path}.buttons`, 1, PATTERN_TRIM_LIMITS.buttons)
    buttons?.forEach((entry, index) => {
      const buttonPath = `${path}.buttons[${index}]`
      const button = record(report, entry, buttonPath, ['id', 'piece', 'x', 'y', 'size'])

      if (!button) {
        return
      }

      id(report, button.id, `${buttonPath}.id`, ids)
      host(button.piece, `${buttonPath}.piece`)
      coordinate(report, button.x, `${buttonPath}.x`)
      coordinate(report, button.y, `${buttonPath}.y`)
      size(button.size, `${buttonPath}.size`, PATTERN_TRIM_LIMITS.buttonMm)
    })
  }

  if ('collar' in trims) {
    const collar = record(report, trims.collar, `${path}.collar`, ['style', 'height'])

    if (collar) {
      oneOf(report, collar.style, `${path}.collar.style`, COLLAR_STYLES)
      size(collar.height, `${path}.collar.height`, PATTERN_TRIM_LIMITS.collarMm)
    }
  }

  for (const kind of ['cuffs', 'hem'] as const) {
    if (!(kind in trims)) continue
    const band = record(report, trims[kind], `${path}.${kind}`, ['height'], ['color'])

    if (band) {
      size(band.height, `${path}.${kind}.height`, PATTERN_TRIM_LIMITS.bandMm)

      if ('color' in band && (typeof band.color !== 'string' || !/^#[0-9a-f]{6}$/.test(band.color))) {
        report(`${path}.${kind}.color`, 'expected #rrggbb')
      }
    }
  }
}
