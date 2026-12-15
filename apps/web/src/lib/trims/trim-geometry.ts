import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  PlaneGeometry,
  Matrix4,
  Quaternion,
  Vector2,
  Vector3,
} from 'three'

import type { PatternPocket, PocketEdge } from '../pattern/pattern-document.ts'
import { FLAP_BUTTON_MM, flapButtonAt, flapShape, pocketOutline, pocketStitchRuns } from '../pattern/trims.ts'
import type { Point2 } from '../pattern/triangulate.ts'
import { type CollarStyle, type GarmentButton, type GarmentPocket, type PanelScale, type PatchShape, isPatch, patchShapeOf, sewnAllRound } from './garment-trims.ts'
import { type SurfaceHit, type SurfaceMap, interpolate } from './surface-map.ts'

/**
 * The trims' 3D shapes on a ready-made garment (`GarmentTrims.tsx` draws
 * them). A pocket is a thin patch laid on the surface under it, lifted
 * along the cloth's normals, with a wall down to the cloth, a rolled lip
 * along its open mouth and dashes of topstitching along its sewn edges; it
 * carries the cloth's own UVs, so it wears the same fabric and print as
 * what it covers, as a pocket cut on grain does (or its own colour). A soft
 * contact shadow round its edge and inside its mouth makes it read as a
 * part sewn on, not an outline, from a phone's distance (client clip 5).
 * A flap is a second patch over the mouth; a pleat, two stitched folds
 * down the middle; a woven label, a thin patch stitched all round. Buttons
 * are one instanced shape for the whole garment, with a bevelled rim, a
 * dished face, four holes and a shadow. A collar is a profile swept round
 * the neckline the model's edges give (`neckline.ts`).
 */

/** How far a pocket stands off the cloth, metres: two layers of cloth and the seam allowance turned under. */
export const POCKET_LIFT = 0.0026
/** The middle of a pocket stands a little prouder, as a patch does over the body. */
const POCKET_PUFF = 0.0016
/** A woven label is thin and flat. */
const LABEL_LIFT = 0.0009
const LABEL_PUFF = 0.0002
/** A patch is twill or felt on a backing: thicker than a label, with a slight dome. */
const PATCH_LIFT = 0.0017
const PATCH_PUFF = 0.0005
/** A patch's border stitch, close to its edge and close-set. */
const PATCH_STITCH_INSET_MM = 3
const PATCH_STITCH_PITCH_MM = 2.6
const PATCH_DASH_MM = 1.9
/** The art sits on the patch's face, just proud of it, within this share of it. */
const PATCH_ART_LIFT = 0.00022
const STITCH_INSET_MM = 5
const LABEL_STITCH_INSET_MM = 2.5
const HEM_INSET_MM = 12
const STITCH_PITCH_MM = 4.6
const DASH_MM = 3
/** A topstitch thread's width and height on the cloth, metres: a heavy contrast thread. */
const THREAD_WIDE = 0.0012
const THREAD_HIGH = 0.0009
/** How far the contact shadow spreads out from the edge, and its depth there. */
const SHADOW_MM = 9
const SHADOW_ALPHA = 0.5
/** How far the shadow inside an open mouth reaches down, and its depth at the edge. */
const MOUTH_SHADOW_MM = 10
const MOUTH_SHADOW_ALPHA = 0.32
/** A pleat's folds either side of the middle, as a share of the pocket's width. */
const PLEAT_SHARE = 0.17
/** Points round a pocket's edge, and rings in to its middle. */
const EDGE_POINTS = 72
const RINGS = 6

export type HostPart = {
  /** Float attributes besides position and normal (uv, uv1, inkUv…), carried onto a pocket. */
  extra: { name: string; array: ArrayLike<number>; itemSize: number }[]
}

/** The panel point of a point on a pocket, millimetres from its centre. */
function onPanel({ pocket, scale, mm }: { pocket: Pick<GarmentPocket, 'x' | 'y'>; scale: PanelScale; mm: Point2 }): [number, number] {
  return [pocket.x + mm[0] / scale.mmX, pocket.y + mm[1] / scale.mmY]
}

/** A closed ring resampled to `count` points evenly spaced along it. */
export function resampleRing(ring: readonly Point2[], count: number): Point2[] {
  const closed = [...ring, ring[0]!]
  const lengths = [0]

  for (let k = 1; k < closed.length; k += 1) {
    lengths.push(lengths[k - 1]! + Math.hypot(closed[k]![0] - closed[k - 1]![0], closed[k]![1] - closed[k - 1]![1]))
  }

  const total = lengths[lengths.length - 1]!
  const out: Point2[] = []
  let segment = 1

  for (let n = 0; n < count; n += 1) {
    const at = (n / count) * total

    while (segment < closed.length - 1 && lengths[segment]! < at) {
      segment += 1
    }

    const a = closed[segment - 1]!
    const b = closed[segment]!
    const span = lengths[segment]! - lengths[segment - 1]!
    const t = span > 0 ? (at - lengths[segment - 1]!) / span : 0
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }

  return out
}

/** The pocket in its own millimetre frame, centred, as the pattern's pockets are drawn. */
function mmPocket(pocket: GarmentPocket): PatternPocket {
  return { id: pocket.id, piece: pocket.panel, x: 0, y: 0, w: pocket.w, h: pocket.h, ...(pocket.r ? { r: pocket.r } : {}), sewn: pocket.sewn, ...(pocket.flap ? { flap: pocket.flap } : {}) }
}

/**
 * A patch's outline, millimetres about its centre, anticlockwise from the
 * top left as `pocketOutline` runs: a rectangle with every corner rounded
 * by `r`, a circle `w` across, or a shield (flat top, straight sides down
 * to just past half way, then curving in to a point).
 */
export function patchOutline({ shape, w, h, r = 0 }: { shape: PatchShape; w: number; h: number; r?: number }): Point2[] {
  const out: Point2[] = []

  if (shape === 'circle') {
    for (let k = 0; k < 64; k += 1) {
      const a = Math.PI / 2 + (Math.PI * 2 * k) / 64 + Math.PI / 4
      out.push([(Math.cos(a) * w) / 2, (Math.sin(a) * h) / 2])
    }

    return out
  }

  const x0 = -w / 2
  const x1 = w / 2
  const y1 = h / 2

  if (shape === 'shield') {
    const shoulder = y1 - h * 0.45
    const c = Math.min(4, w / 10)
    out.push([x0 + c, y1], [x0, y1 - c], [x0, shoulder])

    // Each side curves from its straight edge in to the point at the bottom.
    for (let k = 1; k <= 12; k += 1) {
      const t = k / 12
      out.push([x0 * (1 - t * t), shoulder - (shoulder + h / 2) * Math.sin((t * Math.PI) / 2)])
    }

    for (let k = 11; k >= 1; k -= 1) {
      const t = k / 12
      out.push([x1 * (1 - t * t), shoulder - (shoulder + h / 2) * Math.sin((t * Math.PI) / 2)])
    }

    out.push([x1, shoulder], [x1, y1 - c], [x1 - c, y1])
    return out
  }

  const y0 = -h / 2
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))

  if (rr <= 0) {
    return [
      [x0, y1],
      [x0, y0],
      [x1, y0],
      [x1, y1],
    ]
  }

  const arc = (ox: number, oy: number, from: number) => {
    for (let k = 0; k < 6; k += 1) {
      const a = from + (Math.PI / 2) * (k / 5)
      out.push([ox + Math.cos(a) * rr, oy + Math.sin(a) * rr])
    }
  }

  arc(x0 + rr, y1 - rr, Math.PI / 2)
  arc(x0 + rr, y0 + rr, Math.PI)
  arc(x1 - rr, y0 + rr, Math.PI * 1.5)
  arc(x1 - rr, y1 - rr, 0)
  return out
}

/** A pocket's outline in its own frame: a patch's shape, or the pocket's. */
function outlineOf(pocket: GarmentPocket): Point2[] {
  return isPatch(pocket) ? patchOutline({ shape: patchShapeOf(pocket), w: pocket.w, h: pocket.h, r: pocket.r }) : pocketOutline(mmPocket(pocket))
}

/** Which edge a point on the pocket's ring lies on: the top is its mouth unless sewn. */
function edgeOf({ pocket, p }: { pocket: GarmentPocket; p: Point2 }): PocketEdge {
  const dx = p[0] / (pocket.w / 2)
  const dy = p[1] / (pocket.h / 2)

  if (dy > 0.999) return 'top'
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'left' : 'right'
  return 'bottom'
}

export type BuiltPocket = {
  /** The patch and its wall, with the host's attributes; drawn in the host's own material (or its own colour). */
  patch: BufferGeometry
  /** The rolled lip along its open mouth, or null when it has none showing. */
  lip: BufferGeometry | null
  /** The soft shadow round its edge and inside its mouth (RGBA vertex colours); never exported. */
  shadow: BufferGeometry | null
  /** The cloth part it sits on (whose material it wears). */
  part: number
  /** Thread dashes along its sewn edges and its hem. */
  dashes: Matrix4[]
  /** Its flap, built as a patch of its own over the mouth, or null. */
  flap: BuiltPocket | null
  /** Where the flap's button goes (a panel point), or null. */
  flapButton: { x: number; y: number; size: number } | null
  /**
   * A patch's face again, just proud of it, with UVs across its box
   * (0 to 1, y up) for its words or graphic; null for anything else.
   */
  art: BufferGeometry | null
}

/**
 * A pocket laid on the garment. Null when its middle isn't on printable
 * cloth (a panel point off the model).
 */
export function buildPocket({
  pocket,
  scale,
  map,
  hosts,
  base = 0,
}: {
  pocket: GarmentPocket
  scale: PanelScale
  map: SurfaceMap
  hosts: readonly HostPart[]
  /** Stood off the cloth this much more (a flap over its pocket), metres. */
  base?: number
}): BuiltPocket | null {
  const middle = map.locate(pocket.panel, pocket.x, pocket.y)

  if (!middle) {
    return null
  }

  const label = sewnAllRound(pocket)
  const patchy = isPatch(pocket)
  const edgeLift = base + (patchy ? PATCH_LIFT : label ? LABEL_LIFT : POCKET_LIFT)
  const puff = patchy ? PATCH_PUFF : label ? LABEL_PUFF : POCKET_PUFF

  const host = hosts[middle.part]!
  const ring = resampleRing(outlineOf(pocket), EDGE_POINTS)
  const positions: number[] = []
  const normals: number[] = []
  const extras = host.extra.map(() => [] as number[])
  let last: SurfaceHit = middle

  /** One vertex: the cloth under a pocket point, lifted. */
  const push = (mm: Point2, lift: number) => {
    const [x, y] = onPanel({ pocket, scale, mm })
    const hit = map.locate(pocket.panel, x, y)
    // Off the cloth (a seam's gap, past an edge): the last point found stands in.
    const at = hit && hit.part === middle.part ? hit : last
    last = at
    positions.push(at.point[0] + at.normal[0] * lift, at.point[1] + at.normal[1] * lift, at.point[2] + at.normal[2] * lift)
    normals.push(...at.normal)
    host.extra.forEach((attribute, k) => extras[k]!.push(...interpolate({ array: attribute.array, itemSize: attribute.itemSize, hit: at })))
    return positions.length / 3 - 1
  }

  const indices: number[] = []
  // Rings from the edge in to the middle: the edge stands at the lift, the middle puffs a little.
  const rings: number[][] = []

  for (let k = 0; k < RINGS; k += 1) {
    const s = 1 - k / RINGS
    const lift = edgeLift + puff * (1 - s * s)
    rings.push(ring.map(([mx, my]) => push([mx * s, my * s], lift)))
  }

  const centre = push([0, 0], edgeLift + puff)

  for (let k = 0; k < RINGS - 1; k += 1) {
    for (let n = 0; n < EDGE_POINTS; n += 1) {
      const a = rings[k]![n]!
      const b = rings[k]![(n + 1) % EDGE_POINTS]!
      const c = rings[k + 1]![(n + 1) % EDGE_POINTS]!
      const d = rings[k + 1]![n]!
      indices.push(a, b, c, a, c, d)
    }
  }

  const inner = rings[RINGS - 1]!

  for (let n = 0; n < EDGE_POINTS; n += 1) {
    indices.push(inner[n]!, inner[(n + 1) % EDGE_POINTS]!, centre)
  }

  // The wall: the edge down to just above the cloth (or the pocket under a flap), all round.
  const foot = ring.map((mm) => push(mm, base + 0.0002))

  for (let n = 0; n < EDGE_POINTS; n += 1) {
    const a = rings[0]![n]!
    const b = rings[0]![(n + 1) % EDGE_POINTS]!
    indices.push(a, foot[n]!, foot[(n + 1) % EDGE_POINTS]!, a, foot[(n + 1) % EDGE_POINTS]!, b)
  }

  const patch = new BufferGeometry()
  patch.setAttribute('position', new Float32BufferAttribute(positions, 3))
  patch.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  host.extra.forEach((attribute, k) => patch.setAttribute(attribute.name, new Float32BufferAttribute(extras[k]!, attribute.itemSize)))
  // The ring winds anticlockwise in the panel; which way that faces on the model depends on its UVs.
  const facing = faceOut({ positions, normals, a: rings[1]![0]!, b: rings[1]![1]!, c: rings[2]![1]! })
  patch.setIndex(facing ? indices : flipWinding(indices))

  const lip = label ? null : lipGeometry({ pocket, ring, rings, positions, normals })
  const art = patchy && (pocket.text || pocket.graphic) ? artGeometry({ pocket, ring, positions, normals, rings, centre, facing }) : null
  const shadow = shadowGeometry({ pocket, ring, scale, map, part: middle.part, base, edgeLift, puff })
  const flapAt = !label && pocket.flap ? flapShape(mmPocket(pocket)) : null
  // The flap: a patch of its own over the mouth, standing on the pocket, sewn along its top.
  const flap = flapAt
    ? buildPocket({
        pocket: { id: `${pocket.id}-flap`, panel: pocket.panel, ...onPanelPoint({ pocket, scale, mm: [flapAt.x, flapAt.y] }), w: flapAt.w, h: flapAt.h, ...(flapAt.r ? { r: flapAt.r } : {}), sewn: ['top'], ...(pocket.color ? { color: pocket.color } : {}) },
        scale,
        map,
        hosts,
        base: base + POCKET_LIFT + puff * 0.6,
      })
    : null
  const buttonMm = flapAt ? flapButtonAt(mmPocket(pocket)) : null
  const flapButton = buttonMm ? { ...onPanelPoint({ pocket, scale, mm: buttonMm }), size: FLAP_BUTTON_MM + 3 } : null
  return { patch, lip, shadow, part: middle.part, dashes: pocketStitches({ pocket, scale, map, part: middle.part, lift: edgeLift }), flap, flapButton, art }
}

/**
 * A patch's face as its own surface for its art: the face's vertices again,
 * each lifted a hair, its UV the point's place across the patch's box.
 */
function artGeometry({ pocket, ring, positions, normals, rings, centre, facing }: { pocket: GarmentPocket; ring: Point2[]; positions: number[]; normals: number[]; rings: number[][]; centre: number; facing: boolean }) {
  const out: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const vertex = (i: number, mm: Point2) => {
    for (let d = 0; d < 3; d += 1) out.push(positions[i * 3 + d]! + normals[i * 3 + d]! * PATCH_ART_LIFT)
    uvs.push(mm[0] / pocket.w + 0.5, mm[1] / pocket.h + 0.5)
    return out.length / 3 - 1
  }
  const at = rings.map((row, k) => {
    const s = 1 - k / RINGS
    return row.map((i, n) => vertex(i, [ring[n]![0] * s, ring[n]![1] * s]))
  })
  const middle = vertex(centre, [0, 0])

  for (let k = 0; k < RINGS - 1; k += 1) {
    for (let n = 0; n < EDGE_POINTS; n += 1) {
      const m = (n + 1) % EDGE_POINTS
      indices.push(at[k]![n]!, at[k]![m]!, at[k + 1]![m]!, at[k]![n]!, at[k + 1]![m]!, at[k + 1]![n]!)
    }
  }

  for (let n = 0; n < EDGE_POINTS; n += 1) {
    indices.push(at[RINGS - 1]![n]!, at[RINGS - 1]![(n + 1) % EDGE_POINTS]!, middle)
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(out, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setIndex(facing ? indices : flipWinding(indices))
  geometry.computeVertexNormals()
  return geometry
}

function onPanelPoint({ pocket, scale, mm }: { pocket: Pick<GarmentPocket, 'x' | 'y'>; scale: PanelScale; mm: Point2 }) {
  const [x, y] = onPanel({ pocket, scale, mm })
  return { x, y }
}

/**
 * The soft shadow a sewn-on pocket throws: a band on the cloth out from its
 * edge, dark at the edge and gone a few millimetres out, and a band down
 * inside each open edge, where the mouth falls into shade. Black with alpha
 * in RGBA vertex colours.
 */
function shadowGeometry({ pocket, ring, scale, map, part, base, edgeLift, puff }: { pocket: GarmentPocket; ring: Point2[]; scale: PanelScale; map: SurfaceMap; part: number; base: number; edgeLift: number; puff: number }) {
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const at = (mm: Point2, lift: number, alpha: number) => {
    const [x, y] = onPanel({ pocket, scale, mm })
    const hit = map.locate(pocket.panel, x, y)

    if (!hit || hit.part !== part) {
      return -1
    }

    positions.push(hit.point[0] + hit.normal[0] * lift, hit.point[1] + hit.normal[1] * lift, hit.point[2] + hit.normal[2] * lift)
    colors.push(0, 0, 0, alpha)
    return positions.length / 3 - 1
  }
  const quad = (a: number, b: number, c: number, d: number) => {
    if (a >= 0 && b >= 0 && c >= 0 && d >= 0) indices.push(a, b, c, a, c, d)
  }
  // Out from each edge point, across the ring's own direction there.
  const outward = ring.map((p, n) => {
    const before = ring[(n - 1 + ring.length) % ring.length]!
    const after = ring[(n + 1) % ring.length]!
    const tx = after[0] - before[0]
    const ty = after[1] - before[1]
    const length = Math.hypot(tx, ty) || 1
    // The ring winds anticlockwise: its outside is to the right of the way it runs.
    const out: Point2 = [ty / length, -tx / length]
    return out[0] * p[0] + out[1] * p[1] >= 0 ? out : ([-out[0], -out[1]] as Point2)
  })
  const edge = ring.map((p) => at(p, base + 0.00035, SHADOW_ALPHA))
  const far = ring.map((p, n) => at([p[0] + outward[n]![0] * SHADOW_MM, p[1] + outward[n]![1] * SHADOW_MM], base + 0.00025, 0))

  for (let n = 0; n < ring.length; n += 1) {
    const m = (n + 1) % ring.length
    quad(edge[n]!, far[n]!, far[m]!, edge[m]!)
  }

  // Inside the mouth: a band on the pocket's top just below each open edge.
  if (!sewnAllRound(pocket)) {
    const open = ring.map((p) => !pocket.sewn.includes(edgeOf({ pocket, p })))
    const depth = Math.min(MOUTH_SHADOW_MM, Math.min(pocket.w, pocket.h) / 3)
    const rim = ring.map((p, n) => (open[n] ? at(p, edgeLift + 0.00015, MOUTH_SHADOW_ALPHA) : -1))
    const inner = ring.map((p, n) => {
      if (!open[n]) return -1
      const s = Math.max(0, 1 - depth / Math.max(1, Math.hypot(p[0], p[1])))
      return at([p[0] - outward[n]![0] * depth, p[1] - outward[n]![1] * depth], edgeLift + puff * (1 - s * s) + 0.00015, 0)
    })

    for (let n = 0; n < ring.length; n += 1) {
      const m = (n + 1) % ring.length
      if (open[n] && open[m]) quad(rim[n]!, rim[m]!, inner[m]!, inner[n]!)
    }
  }

  // A pleat's crease down the middle, in the fold's own shade.
  if (pocket.pleat) {
    const top = pocket.h / 2 - (pocket.flap ? 0 : HEM_INSET_MM)
    const steps = 12
    const width = 2.2
    const lift = (s: number) => edgeLift + puff * (1 - s * s) + 0.00015

    for (let k = 0; k < steps; k += 1) {
      const y0 = top - ((top + pocket.h / 2) * k) / steps
      const y1 = top - ((top + pocket.h / 2) * (k + 1)) / steps
      const s0 = Math.abs(y0) / (pocket.h / 2)
      const s1 = Math.abs(y1) / (pocket.h / 2)
      quad(at([-width, y0], lift(s0), 0), at([0, y0], lift(s0), 0.38), at([0, y1], lift(s1), 0.38), at([-width, y1], lift(s1), 0))
      quad(at([0, y0], lift(s0), 0.38), at([width, y0], lift(s0), 0), at([width, y1], lift(s1), 0), at([0, y1], lift(s1), 0.38))
    }
  }

  if (!indices.length) {
    return null
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 4))
  geometry.setIndex(indices)
  return geometry
}

export function faceOut({ positions, normals, a, b, c }: { positions: number[]; normals: number[]; a: number; b: number; c: number }) {
  const p = (i: number) => new Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
  const face = new Vector3().crossVectors(p(b).sub(p(a)), p(c).sub(p(a)))
  return face.dot(new Vector3(normals[a * 3], normals[a * 3 + 1], normals[a * 3 + 2])) >= 0
}

export function flipWinding(indices: number[]) {
  const out = indices.slice()

  for (let t = 0; t < out.length; t += 3) {
    ;[out[t + 1], out[t + 2]] = [out[t + 2]!, out[t + 1]!]
  }

  return out
}

/** A rolled band along each open run of the pocket's edge, from its top surface over the edge. */
function lipGeometry({ pocket, ring, rings, positions, normals }: { pocket: GarmentPocket; ring: Point2[]; rings: number[][]; positions: number[]; normals: number[] }) {
  const open = ring.map((p) => !pocket.sewn.includes(edgeOf({ pocket, p })))
  const start = open.findIndex((flag) => !flag)

  if (start < 0 || open.every((flag) => !flag)) {
    return null
  }

  const runs: number[][] = []
  let run: number[] = []

  for (let step = 1; step <= ring.length; step += 1) {
    const n = (start + step) % ring.length

    if (open[n]) {
      run.push(n)
    } else if (run.length) {
      runs.push(run)
      run = []
    }
  }

  if (run.length) runs.push(run)

  const out: number[] = []
  const at = (i: number) => new Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
  const normalAt = (i: number) => new Vector3(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2])
  // The fold's cross-section: up off the top, over, and down the outside (normal, inward) metres.
  // Fuller than a single turn (client clip 5): a hem folded twice reads at a phone's distance.
  const fold: [number, number][] = [
    [0, 0.0034],
    [0.0013, 0.0024],
    [0.0018, 0.0007],
    [0.0012, -0.0006],
    [0, -0.0009],
  ]

  for (const indices of runs.filter((entry) => entry.length >= 2)) {
    const sections = indices.map((n, k) => {
      const edge = at(rings[0]![n]!)
      const normal = normalAt(rings[0]![n]!)
      const inward = at(rings[1]![n]!).sub(edge)
      inward.addScaledVector(normal, -inward.dot(normal)).normalize()
      // The ends taper into the sewn edges.
      const taper = Math.min(1, Math.min(k, indices.length - 1 - k) / 3 + 0.25)
      return fold.map(([up, inn]) => edge.clone().addScaledVector(normal, up * taper - 0.0004).addScaledVector(inward, inn * taper))
    })

    for (let k = 1; k < sections.length; k += 1) {
      for (let f = 1; f < fold.length; f += 1) {
        const a = sections[k - 1]![f - 1]!
        const b = sections[k]![f - 1]!
        const c = sections[k]![f]!
        const d = sections[k - 1]![f]!
        out.push(...a.toArray(), ...b.toArray(), ...c.toArray(), ...a.toArray(), ...c.toArray(), ...d.toArray())
      }
    }
  }

  if (!out.length) {
    return null
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(out, 3))
  geometry.computeVertexNormals()
  return geometry
}

/** A hem stitch just inside each open straight edge, as a patch pocket's turned-down mouth has. */
function hemLines(pocket: PatternPocket): Point2[][] {
  const x0 = -pocket.w / 2 + 3
  const x1 = pocket.w / 2 - 3
  const y0 = -pocket.h / 2 + 3
  const y1 = pocket.h / 2 - 3
  const r = pocket.r ?? 0
  const lines: Record<PocketEdge, Point2[]> = {
    top: [
      [x0, y1 - HEM_INSET_MM + 3],
      [x1, y1 - HEM_INSET_MM + 3],
    ],
    bottom: [
      [x0 + r, y0 + HEM_INSET_MM - 3],
      [x1 - r, y0 + HEM_INSET_MM - 3],
    ],
    left: [
      [x0 + HEM_INSET_MM - 3, y1],
      [x0 + HEM_INSET_MM - 3, y0 + r],
    ],
    right: [
      [x1 - HEM_INSET_MM + 3, y1],
      [x1 - HEM_INSET_MM + 3, y0 + r],
    ],
  }

  return (['top', 'right', 'bottom', 'left'] as const).filter((edge) => !pocket.sewn.includes(edge)).map((edge) => lines[edge])
}

/** Thread dashes along a pocket's sewn edges and its hem, on its top surface. */
function pocketStitches({ pocket, scale, map, part, lift }: { pocket: GarmentPocket; scale: PanelScale; map: SurfaceMap; part: number; lift: number }) {
  const flat = mmPocket(pocket)
  const label = sewnAllRound(pocket)
  const patchy = isPatch(pocket)
  const pleat = pocket.pleat
    ? [-1, 1].map((side): Point2[] => [
        [side * pocket.w * PLEAT_SHARE, pocket.h / 2 - 2],
        [side * pocket.w * PLEAT_SHARE, -pocket.h / 2 + 8],
      ])
    : []
  // A flap sewn along its top only: its free edges are topstitched too, as a flap's are.
  const flapEdges = pocket.sewn.length === 1 && pocket.sewn[0] === 'top' ? pocketStitchRuns({ ...flat, sewn: ['right', 'bottom', 'left'] }, STITCH_INSET_MM) : []
  // A patch: one closed line all round, just inside its edge, whatever its shape.
  const border = patchy
    ? (() => {
        const inset = patchOutline({ shape: patchShapeOf(pocket), w: pocket.w - PATCH_STITCH_INSET_MM * 2, h: pocket.h - PATCH_STITCH_INSET_MM * 2, r: Math.max(0, (pocket.r ?? 0) - PATCH_STITCH_INSET_MM) })
        return [[...inset, inset[0]!]]
      })()
    : null
  const lines = border ?? (label ? pocketStitchRuns(flat, LABEL_STITCH_INSET_MM) : [...pocketStitchRuns(flat, STITCH_INSET_MM), ...hemLines(flat), ...pleat, ...flapEdges])
  const pitch = patchy ? PATCH_STITCH_PITCH_MM : STITCH_PITCH_MM
  const dash = patchy ? PATCH_DASH_MM : DASH_MM
  const dashes: Matrix4[] = []
  const surface = (mm: Point2) => {
    const [x, y] = onPanel({ pocket, scale, mm })
    const hit = map.locate(pocket.panel, x, y)
    return hit && hit.part === part ? hit : null
  }

  for (const line of lines) {
    const cumulative = [0]

    for (let s = 1; s < line.length; s += 1) {
      cumulative.push(cumulative[s - 1]! + Math.hypot(line[s]![0] - line[s - 1]![0], line[s]![1] - line[s - 1]![1]))
    }

    const total = cumulative[cumulative.length - 1]!

    for (let d = 0; d + dash <= total; d += pitch) {
      const a = surface(pointAlong(line, cumulative, d))
      const b = surface(pointAlong(line, cumulative, d + dash))

      if (a && b) {
        dashes.push(dashMatrix({ a, b, lift: lift + 0.0004 }))
      }
    }
  }

  return dashes
}

/** A short box of thread from one surface point to another, lying on the cloth. */
export function dashMatrix({ a, b, lift }: { a: SurfaceHit; b: SurfaceHit; lift: number }) {
  const normal = new Vector3(...a.normal)
  const p0 = new Vector3(...a.point).addScaledVector(normal, lift)
  const p1 = new Vector3(...b.point).addScaledVector(normal, lift)
  const along = p1.clone().sub(p0)
  const length = Math.max(along.length(), 0.0015)
  along.normalize()
  const side = new Vector3().crossVectors(normal, along).normalize()
  const up = new Vector3().crossVectors(along, side)
  const centre = p0.add(p1).multiplyScalar(0.5)
  return new Matrix4().compose(centre, new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(along, side, up)), new Vector3(length, THREAD_WIDE, THREAD_HIGH))
}

function pointAlong(line: readonly Point2[], cumulative: number[], d: number): Point2 {
  let s = 1

  while (s < line.length - 1 && cumulative[s]! < d) {
    s += 1
  }

  const a = line[s - 1]!
  const b = line[s]!
  const len = cumulative[s]! - cumulative[s - 1]!
  const t = len > 0 ? Math.min(1, Math.max(0, (d - cumulative[s - 1]!) / len)) : 0
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** Whether a panel point is on one of these pockets: a button there sits on the pocket. */
export function onPocket({ pockets, panel, x, y, scale }: { pockets: readonly GarmentPocket[]; panel: string; x: number; y: number; scale: (panel: string) => PanelScale }) {
  return pockets.some((pocket) => {
    if (pocket.panel !== panel) return false
    const s = scale(panel)
    return Math.abs((x - pocket.x) * s.mmX) < pocket.w / 2 && Math.abs((y - pocket.y) * s.mmY) < pocket.h / 2
  })
}

export type ButtonShapes = { body: BufferGeometry; holes: BufferGeometry; thread: BufferGeometry; shadow: BufferGeometry }

/**
 * The lathe profile of a four-hole button 15 mm across, (radius, height)
 * metres: a dished face, a raised rim and a bevel down to a rounded foot,
 * so light catches the rim and the face sits in its shade.
 */
export const BUTTON_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0.0009],
  [0.0036, 0.00095],
  [0.0047, 0.0013],
  [0.0056, 0.002],
  [0.0063, 0.0023],
  [0.0069, 0.0021],
  [0.0074, 0.0015],
  [0.0076, 0.0007],
  [0.0073, 0.0001],
  [0.0066, 0],
]

/** One four-hole button, 15 mm across, its face up +y: the body, its holes, the thread crossing them and the shadow under it. */
export function buttonShapes(): ButtonShapes {
  const body = new LatheGeometry(
    BUTTON_PROFILE.map(([r, h]) => new Vector2(r, h)),
    36,
  )
  // Holes sunk into the dish: dark wells wide enough to read.
  const hole = (x: number, z: number) => new CylinderGeometry(0.00085, 0.00085, 0.0003, 12).translate(x, 0.00085, z)
  const holes = merged([hole(0.0018, 0.0018), hole(-0.0018, 0.0018), hole(0.0018, -0.0018), hole(-0.0018, -0.0018)])
  const bar = (angle: number) => new BoxGeometry(0.0054, 0.0006, 0.0007).rotateY(angle).translate(0, 0.00115, 0)
  const thread = merged([bar(Math.PI / 4), bar(-Math.PI / 4)])
  // A square under the button, a little larger; its texture fades from the middle.
  const size = 0.0076 * 2 * 1.55
  const shadow = new PlaneGeometry(size, size).rotateX(-Math.PI / 2).translate(0, -0.0002, 0)
  return { body, holes, thread, shadow }
}

/** Indexed shapes as one (positions and normals), instead of three's BufferGeometryUtils for two calls. */
export function merged(parts: BufferGeometry[]) {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []

  for (const part of parts) {
    const base = positions.length / 3
    positions.push(...Array.from(part.getAttribute('position').array))
    normals.push(...Array.from(part.getAttribute('normal').array))
    indices.push(...Array.from(part.index!.array, (i) => i + base))
    part.dispose()
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setIndex(indices)
  return geometry
}

/**
 * Where a button goes: on the cloth (or the pocket under it), its face along
 * the cloth's normal and its holes square to the panel. Null off the cloth.
 */
/** How far a flap's button stands off the cloth: on the flap, on the pocket. */
export const FLAP_BUTTON_LIFT = POCKET_LIFT * 2 + POCKET_PUFF * 1.1

export function buttonMatrix({ button, map, scale, raised, lift }: { button: Pick<GarmentButton, 'panel' | 'x' | 'y' | 'size'>; map: SurfaceMap; scale: PanelScale; raised: boolean; lift?: number }) {
  const hit = map.locate(button.panel, button.x, button.y)

  if (!hit) {
    return null
  }

  const normal = new Vector3(...hit.normal)
  const across = map.locate(button.panel, Math.min(1, button.x + 4 / scale.mmX), button.y)
  const tangent = across ? new Vector3(...across.point).sub(new Vector3(...hit.point)) : new Vector3(1, 0, 0)
  tangent.addScaledVector(normal, -tangent.dot(normal))

  if (tangent.lengthSq() < 1e-12) {
    tangent.set(1, 0, 0).addScaledVector(normal, -normal.x)
  }

  tangent.normalize()
  const side = new Vector3().crossVectors(tangent, normal).normalize()
  const s = button.size / 15
  const position = new Vector3(...hit.point).addScaledVector(normal, (lift ?? (raised ? POCKET_LIFT + POCKET_PUFF : 0)) + 0.0003)
  return new Matrix4().compose(position, new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(tangent, normal, side)), new Vector3(s, 1, s))
}

/** Thread that shows on a colour: dark on light, light on dark. */
export function threadColorFor(color: string | Color) {
  const base = new Color(color)
  const lum = 0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b
  return lum > 0.35 ? base.clone().multiplyScalar(0.45) : base.clone().lerp(new Color('#f4efe4'), 0.65)
}

/**
 * A collar swept round the neckline. Rib stands up, leaning in a little;
 * a shirt collar has a stand and a fall folded over it down onto the
 * shoulders, with points at the front and a gap there; a polo's is softer,
 * shorter in the stand and rounder at its points.
 */
export function collarGeometry({ loop, axis, style, heightMm }: { loop: readonly [number, number, number][]; axis: [number, number]; style: CollarStyle; heightMm: number }) {
  const points = loop.map(([x, y, z]) => new Vector3(x, y, z))
  const curve = new CatmullRomCurve3(points, true, 'centripetal')
  const samples = 160
  const h = heightMm / 1000
  const open = style !== 'rib'
  // A shirt or polo collar leaves the front centre open, its points either side.
  const gap = open ? (style === 'shirt' ? 0.035 : 0.025) : 0
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const stand = style === 'shirt' ? Math.min(0.03, h * 0.45) : Math.min(0.022, h * 0.38)
  const sections = open ? samples : samples + 1
  let walked = 0
  let previous: Vector3 | null = null

  for (let s = 0; s < sections; s += 1) {
    // From one front edge round the back to the other, or once round for a rib.
    const t = open ? gap + (s / (samples - 1)) * (1 - gap * 2) : s / samples
    const p = curve.getPointAt(t % 1)
    const out = new Vector3(p.x - axis[0], 0, p.z - axis[1]).normalize()
    const up = new Vector3(0, 1, 0).addScaledVector(out, -0.22).normalize()

    if (previous) walked += p.distanceTo(previous)
    previous = p

    // How near a front end, 0 at the back, 1 at the points.
    const end = open ? Math.max(0, 1 - Math.min(t - gap, 1 - gap - t) / 0.12) : 0
    const profile = open ? fallProfile({ stand, fall: h * (style === 'shirt' ? 1 + end * 0.55 : 1 + end * 0.3), end, soft: style === 'polo' }) : ribProfile(h)

    for (let k = 0; k < profile.length; k += 1) {
      const [o, u] = profile[k]!
      const v = p.clone().addScaledVector(out, o).addScaledVector(up, u)
      // The points also reach toward the front.
      if (open && end > 0 && k > 3) v.z += end * end * (h * 0.25) * (k / profile.length)
      positions.push(v.x, v.y, v.z)
      uvs.push(walked / 0.0035, k / (profile.length - 1))
    }
  }

  const ring = open ? FALL_POINTS : RIB_POINTS

  for (let s = 0; s < sections - 1; s += 1) {
    for (let k = 0; k < ring - 1; k += 1) {
      const a = s * ring + k
      const b = (s + 1) * ring + k
      indices.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

const RIB_POINTS = 9

/**
 * A ribbed band knitted onto an open edge (`neckline.ts`'s `findCuffs` or
 * `findHem`): the rib's cross-section swept round the loop, running `along`
 * off it for `heightMm`, drawn in a little at its far edge (`gather`, a
 * share of its radius) as a cuff's or a hem band's rib pulls in. UVs: u
 * round the loop in rib repeats (as the collar's), v across the band.
 */
export function bandGeometry({ loop, along, heightMm, gather = 0.06 }: { loop: readonly [number, number, number][]; along: readonly [number, number, number]; heightMm: number; gather?: number }) {
  const points = loop.map(([x, y, z]) => new Vector3(x, y, z))
  const curve = new CatmullRomCurve3(points, true, 'centripetal')
  const centre = points.reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(1 / Math.max(1, points.length))
  const run = new Vector3(...along).normalize()
  const h = heightMm / 1000
  const samples = Math.max(48, Math.min(200, Math.round(curve.getLength() / 0.004)))
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  // The rib's cross-section as the collar's: (out, along) metres, from inside over the far edge to outside.
  const profile = ribProfile(h).map(([o, u]) => [o, Math.max(-0.003, u)] as const)
  let walked = 0
  let previous: Vector3 | null = null

  for (let s = 0; s <= samples; s += 1) {
    const p = curve.getPointAt((s / samples) % 1)
    const radial = p.clone().sub(centre)
    radial.addScaledVector(run, -radial.dot(run))
    const out = radial.clone().normalize()
    if (previous) walked += p.distanceTo(previous)
    previous = p

    for (let k = 0; k < profile.length; k += 1) {
      const [o, u] = profile[k]!
      const pull = 1 - gather * Math.max(0, u / h)
      const v = centre.clone().addScaledVector(radial, pull).add(p.clone().sub(centre).sub(radial)).addScaledVector(out, o).addScaledVector(run, u)
      positions.push(v.x, v.y, v.z)
      uvs.push(walked / 0.0035, k / (profile.length - 1))
    }
  }

  for (let s = 0; s < samples; s += 1) {
    for (let k = 0; k < RIB_POINTS - 1; k += 1) {
      const a = s * RIB_POINTS + k
      const b = (s + 1) * RIB_POINTS + k
      indices.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * A rivet's and a snap's metal, 15 mm across as a button is (so
 * `buttonMatrix` sizes them alike), face up +y. A rivet: a low dome on a
 * thin flange, a dimple at its crown. A snap: a flat cap with a rolled rim
 * and a ring pressed into its face.
 */
export const RIVET_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0.0029],
  [0.0007, 0.0028],
  [0.0011, 0.0031],
  [0.0024, 0.0033],
  [0.0045, 0.0029],
  [0.0058, 0.0022],
  [0.0064, 0.0013],
  [0.0074, 0.0009],
  [0.0076, 0.0004],
  [0.0072, 0],
]
export const SNAP_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0.0026],
  [0.0036, 0.0026],
  [0.0039, 0.0023],
  [0.0043, 0.0026],
  [0.0063, 0.0027],
  [0.0072, 0.0024],
  [0.0076, 0.0015],
  [0.0075, 0.0005],
  [0.007, 0],
]

export function studShapes() {
  const lathe = (profile: readonly (readonly [number, number])[]) => new LatheGeometry(profile.map(([r, h]) => new Vector2(r, h)), 40)
  return { rivet: lathe(RIVET_PROFILE), snap: lathe(SNAP_PROFILE) }
}

/** A rib's cross-section, (out, up) metres: from inside the neck, over the top, to outside. */
function ribProfile(h: number): [number, number][] {
  return [
    [-0.0018, -0.004],
    [-0.0021, 0],
    [-0.0021, h * 0.7],
    [-0.0014, h * 0.95],
    [0.0002, h],
    [0.0016, h * 0.95],
    [0.0024, h * 0.7],
    [0.0026, 0],
    [0.0023, -0.004],
  ]
}

const FALL_POINTS = 10

/**
 * A folded collar's cross-section, (out, up) metres: up the inside of the
 * stand, over the fold, and down the fall lying over the stand and onto the
 * shoulders, then back up its underside to close it.
 */
function fallProfile({ stand, fall, end, soft }: { stand: number; fall: number; end: number; soft: boolean }): [number, number][] {
  const fold = stand + 0.002
  // The fall lies out over the shoulder; nearer the points it hangs straighter.
  const reach = fall * (soft ? 0.62 : 0.7) * (1 - end * 0.25)
  const drop = fall * (soft ? 0.72 : 0.78)
  return [
    [-0.0016, -0.003],
    [-0.0018, stand * 0.6],
    [-0.0008, fold],
    [0.0014, fold + 0.0006],
    [0.0032, fold - 0.003],
    [reach * 0.45, fold - drop * 0.45],
    [reach, fold - drop],
    [reach - 0.0016, fold - drop + 0.0012],
    [0.0026, fold - 0.0035],
    [0.0022, -0.003],
  ]
}

/** A geometry's attribute as a plain array (for the hosts' UVs). */
export function attributeArray(attribute: BufferAttribute) {
  return attribute.array as ArrayLike<number>
}
