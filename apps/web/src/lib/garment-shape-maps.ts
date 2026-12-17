import { type GarmentShape, isNeutralShape } from './garment-shape-params.ts'

/**
 * Region maps for the shape sliders beyond the tee: the hoodie, vest, crop
 * top, dress and trousers, then the slip, overall dress and gown, and the
 * sleeved outfits (coat, suit, tailored suit, shirt & skirt). Like the tee's (`garment-shape.ts`), each moves
 * vertices only, never adds or removes one, and leaves UVs alone, so
 * prints ride along with the cloth.
 *
 * Each model is pinned by its template version (a new mesh is a new
 * version), so its landmarks are constants here, measured from the model
 * in garment space (+x the wearer's left, +y up, +z the front, metres).
 * `garment-shape-maps.test.ts` measures them again from each GLB and checks
 * these numbers, then checks the limits keep every seam sewn and no row of
 * cloth crosses another.
 *
 * Every displacement is a function of a vertex's position and its part, so
 * cloth that two meshes share (the hoodie is layered: its sleeves, cuffs,
 * hood and hem band are sewn to the body vertex for vertex) moves as one.
 */

export type ShapeMapPart = 'body' | 'sleeves' | 'body-or-sleeves'

/** One mesh as the map measures it: its part, positions (flat xyz, garment space) and triangles. */
export type ShapeMapMeasurePart = {
  part: string
  positions: ArrayLike<number>
  /** Triangle corners; none for an unindexed mesh. */
  index?: ArrayLike<number> | null
}

/** What the rig needs from a template's map (`createShapeRig`). */
export type ShapeMap<Frame = unknown> = {
  /** Mesh (or ancestor) name → the part the map treats it as. */
  parts: Record<string, string>
  /**
   * Every mesh of the model, each its own part, named by the mesh: the
   * downloaded models keep their cloth, linings and buttons in meshes split
   * by material, not by piece, so `parts` can't name them.
   */
  eachMesh?: boolean
  /** The landmarks, from the model's parts in garment space; null when they can't be found. */
  measure: (input: { parts: ShapeMapMeasurePart[] }) => Frame | null
  /** The displaced copy of `positions` (flat xyz, garment space). */
  deform: (input: { positions: ArrayLike<number>; part: string; shape: GarmentShape; frame: Frame }) => Float32Array
}

type Vec3 = readonly [number, number, number]

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = clamp01((value - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

/** Width eases in over this far below the armpit, so the armholes don't open. */
const WIDTH_EASE = 0.1
/** The deepest neckline drop, metres (the tee's). */
const NECK_DROP = 0.08
/** The drop fades out over this far below the neckline; > NECK_DROP, so no folds. */
const NECK_FADE = 0.15

/** Body length: everything below `topY` moves, the hem by `drop`. */
function lengthDrop({ y, topY, bandY, drop }: { y: number; topY: number; bandY: number; drop: number }) {
  return y < topY ? clamp01((topY - y) / (topY - bandY)) * drop : 0
}

// --- Hoodie ------------------------------------------------------------------

type HoodieSleeve = {
  /** Unit direction armpit → cuff (the arms hang down and a little forward). */
  axis: Vec3
  /** Top of the ribbed cuff: below it the cuff moves whole. */
  cuffBandY: number
  /** Which way is out from the body, in x. */
  side: 1 | -1
}

export type HoodieFrame = {
  centerX: number
  /** The lowest point where a sleeve is sewn to the body. */
  armpitY: number
  /** Top of the ribbed hem band: below it the band moves whole. */
  hemBandY: number
  /** Half the body's width just below the armpits: how far out a sleeve hangs. */
  halfWidth: number
  sleeves: { plusX: HoodieSleeve; minusX: HoodieSleeve }
}

function unit(vector: Vec3): Vec3 {
  const length = Math.hypot(...vector)
  return [vector[0] / length, vector[1] / length, vector[2] / length]
}

/** `hoodie@1`, measured from `public/models/hoodie.glb`. */
export const HOODIE_FRAME: HoodieFrame = {
  centerX: -0.0023,
  armpitY: 1.164,
  hemBandY: 1.0,
  halfWidth: 0.22,
  sleeves: {
    // Armpit-level centroid → cuff centroid of each sleeve.
    plusX: { axis: unit([0.027, -0.262, 0.102]), cuffBandY: 0.96, side: 1 },
    minusX: { axis: unit([-0.024, -0.254, 0.112]), cuffBandY: 0.96, side: -1 },
  },
}

/** The hoodie's neck rib (in `body-4` with the left sleeve and both cuffs) sits above this. */
const HOODIE_NECK_RIB_Y = 1.5

function deformHoodie({
  positions,
  part,
  shape,
  frame,
}: {
  positions: ArrayLike<number>
  part: string
  shape: GarmentShape
  frame: HoodieFrame
}) {
  const out = Float32Array.from(positions)

  if (isNeutralShape({ shape })) {
    return out
  }

  const { centerX, armpitY, hemBandY } = frame
  const drop = (armpitY - hemBandY) * (shape.bodyLength ?? 0)
  const width = shape.bodyWidth ?? 0

  for (let index = 0; index < out.length; index += 3) {
    const x = positions[index]!
    const y = positions[index + 1]!
    const z = positions[index + 2]!
    const sleeve = part === 'sleeves' || (part === 'body-or-sleeves' && y <= HOODIE_NECK_RIB_Y)
    let [dx, dy, dz] = [0, 0, 0]

    if (y < armpitY) {
      const ease = smoothstep(0, WIDTH_EASE, armpitY - y)

      if (sleeve) {
        const { axis, cuffBandY, side } = x >= centerX ? frame.sleeves.plusX : frame.sleeves.minusX
        const amount = (side === 1 ? shape.leftSleeveLength : shape.rightSleeveLength) ?? 0
        // The sleeve below the armpit stretches along the arm; the cuff rides along whole.
        const span = (armpitY - cuffBandY) / -axis[1]
        const along = clamp01((armpitY - y) / (armpitY - cuffBandY)) * amount * span
        dx += axis[0] * along
        dy += axis[1] * along
        dz += axis[2] * along
        // A wider body carries its sleeves out with it.
        dx += side * width * frame.halfWidth * ease
      } else {
        dy -= lengthDrop({ y, topY: armpitY, bandY: hemBandY, drop })
        dx += (x - centerX) * width * ease
      }
    }

    out[index] = x + dx
    out[index + 1] = y + dy
    out[index + 2] = z + dz
  }

  return out
}

export const HOODIE_SHAPE_MAP: ShapeMap<HoodieFrame> = {
  parts: {
    body: 'body',
    'body-3': 'body',
    // The hood's left side and the hem band.
    'body-5': 'body',
    'body-6': 'body',
    'body-1': 'sleeves',
    'body-2': 'sleeves',
    'body-7': 'sleeves',
    // The left sleeve's top, both cuffs, and the neck rib.
    'body-4': 'body-or-sleeves',
  },
  measure: () => HOODIE_FRAME,
  deform: deformHoodie,
}

// --- Vest, crop top, dress -----------------------------------------------------

export type BodiceFrame = {
  centerX: number
  centerZ: number
  hemY: number
  /** Where the armholes bottom out: width eases in below. */
  armpitY: number
  /** Where length starts: the armpit, or the dress's waist. */
  lengthTopY: number
  /** The flare starts here and grows toward the hem (the dress). */
  flareTopY: number
  /** The neckline's lowest point, its half width, and the depth (z) between its front and back; none without a neckline slider. */
  neck?: { bottomY: number; halfWidth: number; centerZ: number }
}

/** `vest@1`: sleeveless, with a V neck. */
export const VEST_FRAME: BodiceFrame = {
  centerX: 0,
  centerZ: 0.0028,
  hemY: 0.872,
  armpitY: 1.186,
  lengthTopY: 1.186,
  flareTopY: 1.186,
  neck: { bottomY: 1.265, halfWidth: 0.072, centerZ: 0.0271 },
}

/** `crop@1`: short set-in sleeves in the same mesh, above the armpit. */
export const CROP_FRAME: BodiceFrame = {
  centerX: 0,
  centerZ: 0.0043,
  hemY: 1.079,
  armpitY: 1.26,
  lengthTopY: 1.26,
  flareTopY: 1.26,
  neck: { bottomY: 1.438, halfWidth: 0.065, centerZ: 0.0139 },
}

/** `dress@1`: sleeveless; its length and flare are the skirt's, from the waist. */
export const DRESS_FRAME: BodiceFrame = {
  centerX: 0,
  centerZ: -0.0004,
  hemY: 0.378,
  armpitY: 1.265,
  lengthTopY: 1,
  flareTopY: 1,
  neck: { bottomY: 1.408, halfWidth: 0.07, centerZ: 0.0201 },
}

function deformBodice({ positions, shape, frame }: { positions: ArrayLike<number>; shape: GarmentShape; frame: BodiceFrame }) {
  const out = Float32Array.from(positions)

  if (isNeutralShape({ shape })) {
    return out
  }

  const { centerX, centerZ, hemY, armpitY, lengthTopY, flareTopY, neck } = frame
  const drop = (lengthTopY - hemY) * (shape.bodyLength ?? 0)
  const width = shape.bodyWidth ?? 0
  const flare = shape.hemFlare ?? 0
  const neckDrop = NECK_DROP * (shape.necklineDepth ?? 0)

  for (let index = 0; index < out.length; index += 3) {
    const x = positions[index]!
    const y = positions[index + 1]!
    const z = positions[index + 2]!
    let [dx, dy, dz] = [0, 0, 0]

    dy -= lengthDrop({ y, topY: lengthTopY, bandY: hemY, drop })

    if (width !== 0 && y < armpitY) {
      dx += (x - centerX) * width * smoothstep(0, WIDTH_EASE, armpitY - y)
    }

    // The skirt opens toward the hem, round (x and z), from nothing at the waist.
    if (flare !== 0 && y < flareTopY) {
      const t = clamp01((flareTopY - y) / (flareTopY - hemY))
      dx += (x - centerX) * flare * t * t
      dz += (z - centerZ) * flare * t * t
    }

    // The tee's neckline: the centre front drops, the sides and back stay.
    if (neckDrop !== 0 && neck) {
      const across = Math.min(1, Math.abs(x - centerX) / neck.halfWidth)
      const profile = Math.cos((across * Math.PI) / 2) ** 2
      const front = smoothstep(neck.centerZ - 0.01, neck.centerZ + 0.05, z)
      const down = clamp01(1 - (neck.bottomY - y) / NECK_FADE)
      dy -= neckDrop * profile * front * down
    }

    out[index] = x + dx
    out[index + 1] = y + dy
    out[index + 2] = z + dz
  }

  return out
}

/** A baked pattern garment: one mesh, `body-pattern`, under `pattern-garment`. */
function bodiceMap(frame: BodiceFrame): ShapeMap<BodiceFrame> {
  return {
    parts: { 'body-pattern': 'body' },
    measure: () => frame,
    deform: ({ positions, shape, frame: measured }) => deformBodice({ positions, shape, frame: measured }),
  }
}

export const VEST_SHAPE_MAP = bodiceMap(VEST_FRAME)
export const CROP_SHAPE_MAP = bodiceMap(CROP_FRAME)
export const DRESS_SHAPE_MAP = bodiceMap(DRESS_FRAME)

// --- Trousers -------------------------------------------------------------------

export type TrousersFrame = {
  centerX: number
  /** The top of the gap between the legs: below it each leg is its own tube. */
  crotchY: number
  hemY: number
  /** The waist and hip width fades out over this far below the crotch. */
  hipFade: number
}

/**
 * `trousers@2` (15 Dec): the seat drapes the crotch 2.5 cm lower than
 * `@1`'s 0.6805, and the seat and thighs take up the hem 1.9 cm (`@1`: 0.039).
 */
export const TROUSERS_FRAME: TrousersFrame = {
  centerX: 0,
  crotchY: 0.6553,
  hemY: 0.0577,
  hipFade: 0.2,
}

function deformTrousers({ positions, shape, frame }: { positions: ArrayLike<number>; shape: GarmentShape; frame: TrousersFrame }) {
  const out = Float32Array.from(positions)

  if (isNeutralShape({ shape })) {
    return out
  }

  const { centerX, crotchY, hemY, hipFade } = frame
  const width = shape.waistWidth ?? 0

  for (let index = 0; index < out.length; index += 3) {
    const x = positions[index]!
    const y = positions[index + 1]!
    let [dx, dy] = [0, 0]

    // Each leg, crotch to hem: weight 0 at the crotch, so the legs stay joined there.
    if (y < crotchY) {
      const amount = (x >= centerX ? shape.leftLegLength : shape.rightLegLength) ?? 0
      dy -= clamp01((crotchY - y) / (crotchY - hemY)) * amount * (crotchY - hemY)
    }

    if (width !== 0) {
      dx += (x - centerX) * width * smoothstep(crotchY - hipFade, crotchY, y)
    }

    out[index] = x + dx
    out[index + 1] = y + dy
  }

  return out
}

export const TROUSERS_SHAPE_MAP: ShapeMap<TrousersFrame> = {
  parts: { 'body-pattern': 'body' },
  measure: () => TROUSERS_FRAME,
  deform: deformTrousers,
}

// --- Slip, overall dress, gown ----------------------------------------------------

/**
 * The downloaded dresses: no sleeves, so the bodice field moves every mesh
 * by its position alone, and cloth that meshes share (linings, straps,
 * buttons) moves as one.
 */
function dressMap(frame: BodiceFrame): ShapeMap<BodiceFrame> {
  return {
    parts: {},
    eachMesh: true,
    measure: () => frame,
    deform: ({ positions, shape, frame: measured }) => deformBodice({ positions, shape, frame: measured }),
  }
}

/** `slip@1`: straps and a bias skirt; length and flare from under the bust. */
export const SLIP_FRAME: BodiceFrame = {
  centerX: 0.002,
  centerZ: 0.02,
  hemY: 0.287,
  armpitY: 1.24,
  lengthTopY: 1.2,
  flareTopY: 1.1,
}

/** `overall@1`: a bib on a skirt; the skirt starts at the waist under the bib. */
export const OVERALL_FRAME: BodiceFrame = {
  centerX: -0.001,
  centerZ: 0.015,
  hemY: 0.605,
  armpitY: 1.24,
  lengthTopY: 1.24,
  flareTopY: 1.24,
}

/** `gown@1`: a fitted bodice to the waist, then a floor-length skirt. */
export const GOWN_FRAME: BodiceFrame = {
  centerX: 0,
  centerZ: 0.01,
  hemY: 0,
  armpitY: 1.36,
  lengthTopY: 1.2,
  flareTopY: 1.2,
}

export const SLIP_SHAPE_MAP = dressMap(SLIP_FRAME)
export const OVERALL_SHAPE_MAP = dressMap(OVERALL_FRAME)
export const GOWN_SHAPE_MAP = dressMap(GOWN_FRAME)

// --- Coat, suit, tailored suit, shirt & skirt ------------------------------------

/**
 * A sleeve, roughly: the line it hangs along, shoulder to cuff, and how far
 * its cloth reaches from that line. A piece of cloth lying all inside it is
 * the sleeve's (its shell, lining, cuff, buttons); the body's pieces only
 * touch it at the armhole.
 */
export type SleeveCapsule = { shoulder: Vec3; cuff: Vec3; radius: number }

/** The landmarks of a sleeved outfit, measured once from its model. */
export type SleevedFrame = {
  centerX: number
  /** Half the body's width under the arms: how far a sleeve moves out with the width. */
  halfWidth: number
  /** +x is the wearer's left. */
  sleeves: { plusX: SleeveCapsule; minusX: SleeveCapsule }
  /**
   * Length: the body's cloth below `topY` moves (the sleeves don't), `hemY`
   * the most. On an outfit it starts below the jacket or shirt and its
   * cuffs, so only the skirt, shorts or trousers lengthen.
   */
  length: { topY: number; hemY: number }
  /** Width fades out between these heights, so trouser legs aren't pushed apart. */
  widthFade?: { topY: number; bottomY: number }
}

/** One mesh, vertex by vertex: which sleeve (1 = +x, -1 = -x, 0 = body) and how far down it. */
type SleevedPiece = { side: Int8Array; weight: Float32Array }

export type SleevedMeasure = SleevedFrame & {
  /** The lowest point a sleeve is sewn to the body: width eases in below. */
  armpitY: number
  /** Each sleeve's cuff distance from its armhole, for its length. */
  reach: { plusX: number; minusX: number }
  /** Unit direction armhole → cuff. */
  axis: { plusX: Vec3; minusX: Vec3 }
  pieces: Record<string, SleevedPiece>
}

/**
 * Width eases in over this far below the armpit on the sleeved outfits:
 * slower than the others', since their seams are sewn with long thin
 * triangles that a quick bend turns over.
 */
const SLEEVED_WIDTH_EASE = 0.2
/** Within this, two vertices of different pieces are sewn together. */
const SEWN = 0.001
/** Within this, two vertices of one mesh are one (split only for their UVs). */
const WELD = 0.0001

function capsuleFrame(capsule: SleeveCapsule) {
  const along: Vec3 = [capsule.cuff[0] - capsule.shoulder[0], capsule.cuff[1] - capsule.shoulder[1], capsule.cuff[2] - capsule.shoulder[2]]
  const length = Math.hypot(...along)
  return { axis: unit(along), length }
}

/** Where `point` sits along the capsule (0 shoulder, 1 cuff) and how far from its line. */
function inCapsule({ capsule, x, y, z }: { capsule: SleeveCapsule; x: number; y: number; z: number }) {
  const { axis, length } = capsuleFrame(capsule)
  const [dx, dy, dz] = [x - capsule.shoulder[0], y - capsule.shoulder[1], z - capsule.shoulder[2]]
  const t = dx * axis[0] + dy * axis[1] + dz * axis[2]
  const r = Math.hypot(dx - t * axis[0], dy - t * axis[1], dz - t * axis[2])
  return { t: t / length, r }
}

/** Each vertex's connected piece within one mesh, vertices welded by position. */
function piecesOf({ positions, index }: { positions: ArrayLike<number>; index?: ArrayLike<number> | null }) {
  const count = positions.length / 3
  const weld = new Map<string, number>()
  const root = new Int32Array(count)

  for (let at = 0; at < count; at += 1) {
    const key = `${Math.round(positions[at * 3]! / WELD)},${Math.round(positions[at * 3 + 1]! / WELD)},${Math.round(positions[at * 3 + 2]! / WELD)}`
    const first = weld.get(key)
    root[at] = first ?? at

    if (first === undefined) {
      weld.set(key, at)
    }
  }

  const find = (at: number) => {
    let top = at

    while (root[top] !== top) {
      top = root[top]!
    }

    while (root[at] !== top) {
      const next = root[at]!
      root[at] = top
      at = next
    }

    return top
  }

  if (index) {
    for (let corner = 0; corner < index.length; corner += 3) {
      const a = find(index[corner]!)
      root[find(index[corner + 1]!)] = a
      root[find(index[corner + 2]!)] = a
    }
  }

  return Array.from({ length: count }, (_, at) => find(at))
}

function cellKey(x: number, y: number, z: number, cell: number) {
  return `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`
}

/** Armhole points closer than this are one run of the seam… */
const ARMHOLE_LINK = 0.025
/** …and a run this long is the seam, not where the arm rests on the body. */
const ARMHOLE_RUN = 20

/**
 * The main groups of points chained together by gaps under `link`: any of
 * `least` points or more, or a tenth the largest's (stray contacts are a
 * handful).
 */
function mainClusters<P extends { x: number; y: number; z: number }>({
  points,
  link,
  least,
}: {
  points: P[]
  link: number
  least: number
}) {
  const grid = new Map<string, number[]>()

  points.forEach(({ x, y, z }, at) => {
    const key = cellKey(x, y, z, link)
    const bucket = grid.get(key)

    if (bucket) {
      bucket.push(at)
    } else {
      grid.set(key, [at])
    }
  })

  const group = new Int32Array(points.length).fill(-1)
  const groups: number[][] = []

  for (let start = 0; start < points.length; start += 1) {
    if (group[start] !== -1) {
      continue
    }

    const members = [start]
    group[start] = start

    for (let next = 0; next < members.length; next += 1) {
      const { x, y, z } = points[members[next]!]!
      const [i, j, k] = [Math.floor(x / link), Math.floor(y / link), Math.floor(z / link)]

      for (let a = -1; a <= 1; a += 1) {
        for (let b = -1; b <= 1; b += 1) {
          for (let c = -1; c <= 1; c += 1) {
            for (const other of grid.get(`${i + a},${j + b},${k + c}`) ?? []) {
              const point = points[other]!

              if (group[other] === -1 && Math.hypot(point.x - x, point.y - y, point.z - z) <= link) {
                group[other] = start
                members.push(other)
              }
            }
          }
        }
      }
    }

    groups.push(members)
  }

  const largest = Math.max(0, ...groups.map((members) => members.length))
  const kept = groups.filter((members) => members.length >= Math.min(least, largest / 10)).flat()
  const keptSet = new Set(kept)
  // A short run right beside the seam is the seam too (where three pieces meet under the arm).
  const near = points
    .map((point, at) => ({ point, at }))
    .filter(
      ({ point, at }) =>
        !keptSet.has(at) &&
        kept.some((other) => Math.hypot(points[other]!.x - point.x, points[other]!.y - point.y, points[other]!.z - point.z) <= link * 1.6),
    )
    .map(({ at }) => at)

  return [...kept, ...near].map((at) => points[at]!)
}

/** Contacts sewn this far down a sleeve (or further) are below its armhole. */
const BELOW_ARMHOLE = 0.6
/** Fewer shared vertices than this is cloth resting on cloth, not a seam. */
const MIN_SEWN = 4
/** A piece is the sleeve's when this much of it lies inside the sleeve's capsule… */
const INSIDE_SLEEVE = 0.5
/** …or, sewn to nothing below the armhole, nearly all of it (a cuff button). */
const INSIDE_LOOSE = 0.9

/**
 * Sort the model's cloth into sleeves and body, piece by piece (a piece is
 * a connected part of one mesh). Each sleeve starts from its largest piece
 * inside its capsule and takes in the pieces sewn to it below the armhole
 * (an under-sleeve, a lining, a cuff) that lie mostly inside the capsule
 * too; a piece the body holds (a waistband next to a hanging arm) never
 * joins, however close. Pieces sewn to nothing below the armhole join a
 * sleeve when they lie all inside it (buttons at a cuff).
 */
function classifySleeves({ frame, parts }: { frame: SleevedFrame; parts: ShapeMapMeasurePart[] }) {
  const capsules = [frame.sleeves.plusX, frame.sleeves.minusX]
  const owner = parts.map(({ positions, index }) => piecesOf({ positions, index }))
  const ids = new Map<string, number>()
  const pieceOf = owner.map((roots, part) =>
    Int32Array.from(roots, (root) => {
      const key = `${part}:${root}`
      const known = ids.get(key)

      if (known !== undefined) {
        return known
      }

      ids.set(key, ids.size)
      return ids.size - 1
    }),
  )
  const size = new Float64Array(ids.size)
  const inside = [new Float64Array(ids.size), new Float64Array(ids.size)]
  const grid = new Map<string, number[]>()
  const points: number[] = []
  const pointPiece: number[] = []

  parts.forEach(({ positions }, part) => {
    for (let at = 0; at < positions.length / 3; at += 1) {
      const [x, y, z] = [positions[at * 3]!, positions[at * 3 + 1]!, positions[at * 3 + 2]!]
      const piece = pieceOf[part]![at]!
      size[piece] += 1
      capsules.forEach((capsule, which) => {
        const { t, r } = inCapsule({ capsule, x, y, z })

        if (r < capsule.radius && t > -0.05 && t < 1.15) {
          inside[which]![piece] += 1
        }
      })
      const key = cellKey(x, y, z, SEWN)
      const bucket = grid.get(key)

      if (bucket) {
        bucket.push(points.length / 3)
      } else {
        grid.set(key, [points.length / 3])
      }

      points.push(x, y, z)
      pointPiece.push(piece)
    }
  })

  // Pieces sewn together: piece → piece → shared vertices, in all and below each armhole.
  const links = new Map<number, Map<number, { all: number; below: [number, number] }>>()

  for (let at = 0; at < pointPiece.length; at += 1) {
    const [x, y, z] = [points[at * 3]!, points[at * 3 + 1]!, points[at * 3 + 2]!]
    const [i, j, k] = [Math.floor(x / SEWN), Math.floor(y / SEWN), Math.floor(z / SEWN)]
    const seen = new Set<number>()

    for (let a = -1; a <= 1; a += 1) {
      for (let b = -1; b <= 1; b += 1) {
        for (let c = -1; c <= 1; c += 1) {
          for (const other of grid.get(`${i + a},${j + b},${k + c}`) ?? []) {
            const piece = pointPiece[other]!

            if (piece !== pointPiece[at] && !seen.has(piece)) {
              if (Math.hypot(points[other * 3]! - x, points[other * 3 + 1]! - y, points[other * 3 + 2]! - z) <= SEWN) {
                seen.add(piece)
              }
            }
          }
        }
      }
    }

    if (seen.size > 0) {
      const below = capsules.map((capsule) => (inCapsule({ capsule, x, y, z }).t >= BELOW_ARMHOLE ? 1 : 0))
      const from = links.get(pointPiece[at]!) ?? new Map<number, { all: number; below: [number, number] }>()

      for (const piece of seen) {
        const entry = from.get(piece) ?? { all: 0, below: [0, 0] as [number, number] }
        entry.all += 1
        entry.below[0] += below[0]!
        entry.below[1] += below[1]!
        from.set(piece, entry)
      }

      links.set(pointPiece[at]!, from)
    }
  }

  const side = new Int8Array(ids.size)

  capsules.forEach((_, which) => {
    const value = which === 0 ? 1 : -1
    const share = (piece: number) => inside[which]![piece]! / size[piece]!
    const sewnBelow = (piece: number, to: (other: number) => boolean) => {
      let count = 0

      for (const [other, entry] of links.get(piece) ?? []) {
        count += to(other) ? entry.below[which] : 0
      }

      return count
    }
    let seed = -1

    for (let piece = 0; piece < ids.size; piece += 1) {
      if (side[piece] === 0 && share(piece) >= INSIDE_LOOSE && (seed === -1 || size[piece]! > size[seed]!)) {
        seed = piece
      }
    }

    if (seed === -1) {
      return
    }

    const queue = [seed]
    side[seed] = value

    while (queue.length > 0) {
      const piece = queue.pop()!

      for (const [other, entry] of links.get(piece) ?? []) {
        if (
          side[other] === 0 &&
          // A seam, not an arm resting on a panel: its length grows with the piece's (√ of its vertices).
          entry.below[which] >= Math.max(MIN_SEWN, 0.5 * Math.sqrt(size[other]!)) &&
          share(other) >= INSIDE_SLEEVE &&
          // Held more by the sleeve than by cloth that is plainly the body's (a side panel the arm rests on).
          sewnBelow(other, (to) => side[to] === value) > sewnBelow(other, (to) => side[to] === 0 && share(to) < INSIDE_SLEEVE)
        ) {
          side[other] = value
          queue.push(other)
        }
      }
    }

    // Loose pieces all inside the sleeve that no other cloth holds (a button
    // at the cuff, its pieces sewn to each other): grouped, each group joins
    // when nothing outside it and the sleeve holds it.
    const loose = (piece: number) => side[piece] === 0 && share(piece) >= INSIDE_LOOSE
    const visited = new Uint8Array(ids.size)

    for (let start = 0; start < ids.size; start += 1) {
      if (visited[start] || !loose(start)) {
        continue
      }

      const group = [start]
      visited[start] = 1

      for (let next = 0; next < group.length; next += 1) {
        for (const [other, entry] of links.get(group[next]!) ?? []) {
          if (!visited[other] && entry.all >= MIN_SEWN && loose(other)) {
            visited[other] = 1
            group.push(other)
          }
        }
      }

      const members = new Set(group)
      const held = group.some((piece) =>
        [...(links.get(piece) ?? [])].some(([other, entry]) => entry.all >= MIN_SEWN && !members.has(other) && side[other] !== value),
      )

      if (!held) {
        for (const piece of group) {
          side[piece] = value
        }
      }
    }
  })

  return pieceOf.map((pieces) => Int8Array.from(pieces, (piece) => side[piece]!))
}

/**
 * Sort the model's cloth into sleeves and body (`classifySleeves`), then
 * weigh each sleeve vertex by its distance from the armhole (where the
 * sleeve is sewn to the body) over the cuff's, as the tee does: 0 at the
 * seam, so the seam stays sewn, 1 at the cuff.
 */
export function measureSleeved({ frame, parts }: { frame: SleevedFrame; parts: ShapeMapMeasurePart[] }): SleevedMeasure | null {
  const capsules = [
    { side: 1 as const, capsule: frame.sleeves.plusX },
    { side: -1 as const, capsule: frame.sleeves.minusX },
  ]
  const sides = classifySleeves({ frame, parts })

  // The body's vertices, hashed, to find where a sleeve is sewn to it.
  const grid = new Map<string, number[]>()
  const body: number[] = []

  parts.forEach(({ positions }, which) => {
    for (let at = 0; at < positions.length / 3; at += 1) {
      if (sides[which]![at] === 0) {
        const [x, y, z] = [positions[at * 3]!, positions[at * 3 + 1]!, positions[at * 3 + 2]!]
        const key = cellKey(x, y, z, SEWN)
        const bucket = grid.get(key)

        if (bucket) {
          bucket.push(body.length)
        } else {
          grid.set(key, [body.length])
        }

        body.push(x, y, z)
      }
    }
  })

  const sewnToBody = (x: number, y: number, z: number) => {
    const [i, j, k] = [Math.floor(x / SEWN), Math.floor(y / SEWN), Math.floor(z / SEWN)]

    for (let a = -1; a <= 1; a += 1) {
      for (let b = -1; b <= 1; b += 1) {
        for (let c = -1; c <= 1; c += 1) {
          for (const at of grid.get(`${i + a},${j + b},${k + c}`) ?? []) {
            if (Math.hypot(body[at]! - x, body[at + 1]! - y, body[at + 2]! - z) <= SEWN) {
              return true
            }
          }
        }
      }
    }

    return false
  }

  const weights = parts.map(({ positions }) => new Float32Array(positions.length / 3))
  const reach: [number, number] = [0, 0]
  let armpitY = Infinity

  for (const [which, { side, capsule }] of capsules.entries()) {
    const touching: { part: number; at: number; x: number; y: number; z: number }[] = []

    parts.forEach(({ positions }, part) => {
      for (let at = 0; at < positions.length / 3; at += 1) {
        const [x, y, z] = [positions[at * 3]!, positions[at * 3 + 1]!, positions[at * 3 + 2]!]

        if (sides[part]![at] === side && inCapsule({ capsule, x, y, z }).t < BELOW_ARMHOLE && sewnToBody(x, y, z)) {
          touching.push({ part, at, x, y, z })
        }
      }
    })

    // The armhole is a loop: keep its runs of touching points, not the few
    // where the arm rests on the body further down.
    const armhole = mainClusters({ points: touching, link: ARMHOLE_LINK, least: ARMHOLE_RUN })

    if (armhole.length === 0) {
      return null
    }

    const seam = armhole.flatMap(({ x, y, z }) => [x, y, z])
    const onSeam: Set<number>[] = parts.map(() => new Set())

    for (const { part, at, y } of armhole) {
      onSeam[part]!.add(at)
      armpitY = Math.min(armpitY, y)
    }

    // Each sleeve vertex's distance from its armhole, on a grid of the seam for speed.
    const cell = 0.02
    const seamGrid = new Map<string, number[]>()

    for (let at = 0; at < seam.length; at += 3) {
      const key = cellKey(seam[at]!, seam[at + 1]!, seam[at + 2]!, cell)
      const bucket = seamGrid.get(key)

      if (bucket) {
        bucket.push(at)
      } else {
        seamGrid.set(key, [at])
      }
    }

    const cells = [...seamGrid.keys()].map((key) => ({ key, ijk: key.split(',').map(Number) as [number, number, number] }))
    const distance = (x: number, y: number, z: number) => {
      const [i, j, k] = [Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)]
      let best = Infinity

      // Nearest cells first: a cell further than the best so far can't hold anything nearer.
      for (const { key, ijk } of cells) {
        const gap = Math.max(0, Math.abs(ijk[0] - i) - 1, Math.abs(ijk[1] - j) - 1, Math.abs(ijk[2] - k) - 1) * cell

        if (gap >= best) {
          continue
        }

        for (const at of seamGrid.get(key)!) {
          best = Math.min(best, Math.hypot(seam[at]! - x, seam[at + 1]! - y, seam[at + 2]! - z))
        }
      }

      return best
    }

    parts.forEach(({ positions }, part) => {
      for (let at = 0; at < positions.length / 3; at += 1) {
        if (sides[part]![at] === side && !onSeam[part]!.has(at)) {
          const d = distance(positions[at * 3]!, positions[at * 3 + 1]!, positions[at * 3 + 2]!)
          weights[part]![at] = d
          reach[which] = Math.max(reach[which], d)
        }
      }
    })
  }

  const pieces: Record<string, SleevedPiece> = {}

  parts.forEach(({ part, positions }, which) => {
    const side = sides[which]!
    const weight = weights[which]!

    for (let at = 0; at < positions.length / 3; at += 1) {
      if (side[at] !== 0) {
        weight[at] = weight[at]! / reach[side[at] === 1 ? 0 : 1]
      }
    }

    pieces[part] = { side, weight }
  })

  return {
    ...frame,
    armpitY,
    reach: { plusX: reach[0], minusX: reach[1] },
    axis: { plusX: capsuleFrame(frame.sleeves.plusX).axis, minusX: capsuleFrame(frame.sleeves.minusX).axis },
    pieces,
  }
}

/**
 * Sleeves stretch along their own line, armhole to cuff; the body's length
 * moves the hem (the sleeves hang beside it, unmoved); width widens the
 * body about its centre line below the arms and carries the sleeves out
 * with it.
 */
export function deformSleeved({
  positions,
  part,
  shape,
  frame,
}: {
  positions: ArrayLike<number>
  part: string
  shape: GarmentShape
  frame: SleevedMeasure
}) {
  const out = Float32Array.from(positions)
  const piece = frame.pieces[part]

  if (isNeutralShape({ shape }) || !piece || piece.side.length !== positions.length / 3) {
    return out
  }

  const { centerX, armpitY, halfWidth, length, widthFade } = frame
  const width = shape.bodyWidth ?? 0
  const drop = (length.topY - length.hemY) * (shape.bodyLength ?? 0)

  for (let index = 0; index < out.length; index += 3) {
    const x = positions[index]!
    const y = positions[index + 1]!
    const z = positions[index + 2]!
    const side = piece.side[index / 3]!
    const ease = smoothstep(0, SLEEVED_WIDTH_EASE, armpitY - y) * (widthFade ? smoothstep(widthFade.bottomY, widthFade.topY, y) : 1)
    let [dx, dy, dz] = [0, 0, 0]

    if (side !== 0) {
      const plus = side === 1
      const amount = (plus ? shape.leftSleeveLength : shape.rightSleeveLength) ?? 0
      const axis = plus ? frame.axis.plusX : frame.axis.minusX
      const along = piece.weight[index / 3]! * amount * (plus ? frame.reach.plusX : frame.reach.minusX)
      dx += axis[0] * along + side * width * halfWidth * ease
      dy += axis[1] * along
      dz += axis[2] * along
    } else {
      dy -= lengthDrop({ y, topY: length.topY, bandY: length.hemY, drop })

      dx += (x - centerX) * width * ease
    }

    out[index] = x + dx
    out[index + 1] = y + dy
    out[index + 2] = z + dz
  }

  return out
}

function sleevedMap(frame: SleevedFrame): ShapeMap<SleevedMeasure> {
  return {
    parts: {},
    eachMesh: true,
    measure: ({ parts }) => measureSleeved({ frame, parts }),
    deform: deformSleeved,
  }
}

/** `coat@1`: a short coat, its sleeves hanging to the hip beside its hem. */
export const COAT_FRAME: SleevedFrame = {
  centerX: 0,
  halfWidth: 0.19,
  sleeves: {
    plusX: { shoulder: [0.165, 1.349, -0.018], cuff: [0.249, 0.928, 0.039], radius: 0.11 },
    minusX: { shoulder: [-0.183, 1.343, -0.006], cuff: [-0.255, 0.94, 0.034], radius: 0.11 },
  },
  length: { topY: 1.2, hemY: 0.9 },
}

/** `suit@1`: a jacket over Bermuda shorts. Length is the shorts', below the jacket and cuffs. */
export const SUIT_FRAME: SleevedFrame = {
  centerX: 0,
  halfWidth: 0.19,
  sleeves: {
    plusX: { shoulder: [0.235, 1.57, -0.062], cuff: [0.201, 0.961, 0.075], radius: 0.11 },
    minusX: { shoulder: [-0.217, 1.518, -0.055], cuff: [-0.195, 0.837, -0.084], radius: 0.1 },
  },
  length: { topY: 0.8, hemY: 0.605 },
}

/** `tailored@1`: a jacket over trousers. Length is the trousers', from the crotch (below the jacket's hem). */
export const TAILORED_FRAME: SleevedFrame = {
  centerX: 0,
  halfWidth: 0.19,
  sleeves: {
    plusX: { shoulder: [0.207, 1.551, 0.001], cuff: [0.235, 0.879, 0.041], radius: 0.12 },
    minusX: { shoulder: [-0.207, 1.552, 0], cuff: [-0.235, 0.879, 0.041], radius: 0.12 },
  },
  length: { topY: 0.75, hemY: 0.104 },
  widthFade: { topY: 0.75, bottomY: 0.55 },
}

/** `mixed@1`: a long-sleeved shirt tucked into a skirt. Length is the skirt's, below the cuffs. */
export const MIXED_FRAME: SleevedFrame = {
  centerX: 0,
  halfWidth: 0.17,
  sleeves: {
    plusX: { shoulder: [0.179, 1.548, -0.037], cuff: [0.221, 0.9, 0.018], radius: 0.13 },
    minusX: { shoulder: [-0.184, 1.545, -0.043], cuff: [-0.224, 0.9, 0.02], radius: 0.13 },
  },
  length: { topY: 0.88, hemY: 0.267 },
}

export const COAT_SHAPE_MAP = sleevedMap(COAT_FRAME)
export const SUIT_SHAPE_MAP = sleevedMap(SUIT_FRAME)
export const TAILORED_SHAPE_MAP = sleevedMap(TAILORED_FRAME)
export const MIXED_SHAPE_MAP = sleevedMap(MIXED_FRAME)

/** A map with its frame type forgotten, for a table of maps: each measures its own frame. */
export function eraseFrame<Frame>(map: ShapeMap<Frame>): ShapeMap {
  return map as unknown as ShapeMap
}

/** The non-tee maps by garment id (each garment has one template with a shape map). */
export const GARMENT_SHAPE_MAPS: Record<string, ShapeMap> = {
  hoodie: eraseFrame(HOODIE_SHAPE_MAP),
  vest: eraseFrame(VEST_SHAPE_MAP),
  crop: eraseFrame(CROP_SHAPE_MAP),
  dress: eraseFrame(DRESS_SHAPE_MAP),
  trousers: eraseFrame(TROUSERS_SHAPE_MAP),
  slip: eraseFrame(SLIP_SHAPE_MAP),
  overall: eraseFrame(OVERALL_SHAPE_MAP),
  gown: eraseFrame(GOWN_SHAPE_MAP),
  coat: eraseFrame(COAT_SHAPE_MAP),
  suit: eraseFrame(SUIT_SHAPE_MAP),
  tailored: eraseFrame(TAILORED_SHAPE_MAP),
  mixed: eraseFrame(MIXED_SHAPE_MAP),
}
