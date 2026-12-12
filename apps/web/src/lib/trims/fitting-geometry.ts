import { BoxGeometry, BufferGeometry, CatmullRomCurve3, CircleGeometry, CylinderGeometry, Float32BufferAttribute, LatheGeometry, Matrix4, Quaternion, TubeGeometry, Vector2, Vector3 } from 'three'

import type { Point2 } from '../pattern/triangulate.ts'
import { EYELET_MM, type GarmentFitting, LOOP_WIDE_MM, type PanelScale, ZIP_TAPE_MM, beltLoopOffsets } from './garment-trims.ts'
import { type SurfaceHit, type SurfaceMap, interpolate } from './surface-map.ts'
import { type HostPart, dashMatrix, faceOut, flipWinding, merged } from './trim-geometry.ts'

/**
 * Drawstrings, zips and belt loops on a ready-made garment (client
 * feedback, 12 Dec), laid on the surface under their panel points as a
 * pocket is (`trim-geometry.ts`), and kept light: a few hundred triangles
 * each, the repeated parts (eyelets, teeth, cord ends, stitches) instanced.
 *
 * A drawstring is two metal eyelets set in the cloth and a cord out of
 * each, hanging down the cloth with a slight outward bow and off it past
 * the hem, ending in a metal tip. A zip is a tape on the cloth stitched
 * down both edges, a row of interlocking teeth down its middle, stops at
 * its ends and a slider with its pull at the top (or the left end of one
 * running across). A belt loop is a strip of cloth sewn at both ends and
 * standing off the cloth between, for a belt to pass under, with a bar tack
 * at each end.
 */

/** A cord's thickness and its metal tip, metres. */
const CORD_RADIUS = 0.0021
const AGLET_LENGTH = 0.018
/** How far a cord bows out sideways halfway down, as a share of its drop. */
const CORD_BOW = 0.07
/** A zip tape's lift off the cloth, and its teeth. */
const TAPE_LIFT = 0.0011
const TOOTH_PITCH_MM = 3.2
const TOOTH = { along: 0.0022, across: 0.0062, high: 0.0017 }
/** How far a belt loop stands off the cloth in its middle. */
const LOOP_STAND = 0.0042
const LOOP_FOOT = 0.0012

export type BuiltFitting = {
  /** The cloth part it sits on. */
  part: number
  /** Cloth it's made of (a zip's tape, belt loops), with the host's attributes so it can wear the garment's cloth; null for a drawstring. */
  cloth: BufferGeometry | null
  /** Its cords, as one tube geometry; null but for a drawstring. */
  cord: BufferGeometry | null
  /** Metal parts that aren't repeated (a zip's slider, pull and stops), merged. */
  metal: BufferGeometry | null
  /** Eyelets (`eyeletShape`). */
  eyelets: Matrix4[]
  /** A zip's teeth and a cord's tips, as unit boxes and unit cylinders. */
  teeth: Matrix4[]
  aglets: Matrix4[]
  /** Topstitching and bar tacks (unit boxes, as a pocket's). */
  dashes: Matrix4[]
  /** The soft shadow it casts on the cloth (RGBA vertex colours); never exported. */
  shadow: BufferGeometry | null
}

type Frame = { hit: SurfaceHit; point: Vector3; normal: Vector3; right: Vector3; up: Vector3 }

/** The surface at a panel point, with the panel's right and up laid on it. */
function frameAt({ map, panel, x, y, scale, part }: { map: SurfaceMap; panel: string; x: number; y: number; scale: PanelScale; part?: number }): Frame | null {
  const hit = map.locate(panel, x, y)

  if (!hit || (part !== undefined && hit.part !== part)) {
    return null
  }

  const point = new Vector3(...hit.point)
  const normal = new Vector3(...hit.normal)
  const toward = (dx: number, dy: number, fallback: Vector3) => {
    const ahead = map.locate(panel, x + dx, y + dy)
    const behind = ahead ? null : map.locate(panel, x - dx, y - dy)
    const v = ahead ? new Vector3(...ahead.point).sub(point) : behind ? point.clone().sub(new Vector3(...behind.point)) : fallback.clone()
    v.addScaledVector(normal, -v.dot(normal))
    return v.lengthSq() < 1e-12 ? fallback.clone() : v.normalize()
  }
  const right = toward(4 / scale.mmX, 0, new Vector3(1, 0, 0))
  const up = new Vector3().crossVectors(normal, right).normalize()
  // The panel's own up, where the model gives it; else square to the right.
  const panelUp = toward(0, 4 / scale.mmY, up)
  return { hit, point, normal, right, up: panelUp.dot(up) > 0 ? up : up.negate() }
}

/** A box or a lathe shape set at a point: its x along `along`, its y out of the cloth. */
function placed({ at, along, normal, size }: { at: Vector3; along: Vector3; normal: Vector3; size: [number, number, number] }) {
  const x = along.clone().addScaledVector(normal, -along.dot(normal)).normalize()
  const z = new Vector3().crossVectors(x, normal).normalize()
  return new Matrix4().compose(at, new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, normal, z)), new Vector3(...size))
}

/** A dash's box (x along, y across, z up, as `dashMatrix`) from its middle, direction and size. */
function box({ centre, along, normal, size }: { centre: Vector3; along: Vector3; normal: Vector3; size: [number, number, number] }) {
  const x = along.clone().addScaledVector(normal, -along.dot(normal)).normalize()
  const side = new Vector3().crossVectors(normal, x).normalize()
  const up = new Vector3().crossVectors(x, side)
  return new Matrix4().compose(centre, new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, side, up)), new Vector3(...size))
}

/**
 * A strip of cloth on the surface: a grid of millimetre points round a
 * panel point, each lifted off the cloth by `lift`, with walls down to the
 * cloth along its edges. Carries the host's attributes, so it can wear the
 * garment's own material. Null when any of its middle is off this part.
 */
function surfaceStrip({
  map,
  hosts,
  panel,
  origin,
  scale,
  part,
  grid,
  lift,
}: {
  map: SurfaceMap
  hosts: readonly HostPart[]
  panel: string
  origin: { x: number; y: number }
  scale: PanelScale
  part: number
  /** Rows of millimetre points from the origin: rows along the strip, points across it. */
  grid: Point2[][]
  /** Lift at a row and a point across (0 to 1). */
  lift: (row: number, across: number) => number
}) {
  const host = hosts[part]!
  const positions: number[] = []
  const normals: number[] = []
  const extras = host.extra.map(() => [] as number[])
  let last: SurfaceHit | null = null

  const push = (mm: Point2, up: number) => {
    const hit = map.locate(panel, origin.x + mm[0] / scale.mmX, origin.y + mm[1] / scale.mmY)
    const at = hit && hit.part === part ? hit : last
    if (!at) return -1
    last = at
    positions.push(at.point[0] + at.normal[0] * up, at.point[1] + at.normal[1] * up, at.point[2] + at.normal[2] * up)
    normals.push(...at.normal)
    host.extra.forEach((attribute, k) => extras[k]!.push(...interpolate({ array: attribute.array, itemSize: attribute.itemSize, hit: at })))
    return positions.length / 3 - 1
  }

  const across = grid[0]!.length
  const top = grid.map((row, r) => row.map((mm, a) => push(mm, lift(r, a / (across - 1)))))

  if (top.some((row) => row.some((i) => i < 0))) {
    return null
  }

  const indices: number[] = []

  for (let r = 0; r < grid.length - 1; r += 1) {
    for (let a = 0; a < across - 1; a += 1) {
      const p = top[r]![a]!
      const q = top[r]![a + 1]!
      const s = top[r + 1]![a + 1]!
      const t = top[r + 1]![a]!
      indices.push(p, q, s, p, s, t)
    }
  }

  // Walls down to the cloth round its edge, so it reads as a thickness of cloth.
  const ring: Point2[] = [...grid[0]!, ...grid.slice(1, -1).map((row) => row[across - 1]!), ...grid[grid.length - 1]!.slice().reverse(), ...grid.slice(1, -1).reverse().map((row) => row[0]!)]
  const ringTop = [...top[0]!, ...top.slice(1, -1).map((row) => row[across - 1]!), ...top[grid.length - 1]!.slice().reverse(), ...top.slice(1, -1).reverse().map((row) => row[0]!)]
  const feet = ring.map((mm) => push(mm, 0.0002))

  for (let n = 0; n < ring.length; n += 1) {
    const m = (n + 1) % ring.length
    indices.push(ringTop[n]!, feet[n]!, feet[m]!, ringTop[n]!, feet[m]!, ringTop[m]!)
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  host.extra.forEach((attribute, k) => geometry.setAttribute(attribute.name, new Float32BufferAttribute(extras[k]!, attribute.itemSize)))
  const facing = grid.length > 1 && across > 1 ? faceOut({ positions, normals, a: top[0]![0]!, b: top[0]![1]!, c: top[1]![1]! }) : true
  geometry.setIndex(facing ? indices : flipWinding(indices))
  return geometry
}

/** A soft band of shadow on the cloth out from each of a strip's long edges (RGBA vertex colours). */
function edgeShadow({ map, panel, origin, scale, part, edges, reach, alpha }: { map: SurfaceMap; panel: string; origin: { x: number; y: number }; scale: PanelScale; part: number; edges: { line: Point2[]; out: Point2 }[]; reach: number; alpha: number }) {
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const at = (mm: Point2, a: number) => {
    const hit = map.locate(panel, origin.x + mm[0] / scale.mmX, origin.y + mm[1] / scale.mmY)
    if (!hit || hit.part !== part) return -1
    positions.push(hit.point[0] + hit.normal[0] * 0.00035, hit.point[1] + hit.normal[1] * 0.00035, hit.point[2] + hit.normal[2] * 0.00035)
    colors.push(0, 0, 0, a)
    return positions.length / 3 - 1
  }

  for (const { line, out } of edges) {
    const near = line.map((p) => at(p, alpha))
    const far = line.map((p) => at([p[0] + out[0] * reach, p[1] + out[1] * reach], 0))

    for (let k = 0; k < line.length - 1; k += 1) {
      const quad = [near[k]!, far[k]!, far[k + 1]!, near[k + 1]!]
      if (quad.every((i) => i >= 0)) indices.push(quad[0]!, quad[1]!, quad[2]!, quad[0]!, quad[2]!, quad[3]!)
    }
  }

  if (!indices.length) return null
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 4))
  geometry.setIndex(indices)
  return geometry
}

function steps(lengthMm: number, every: number) {
  return Math.max(2, Math.ceil(lengthMm / every) + 1)
}

/**
 * A fitting laid on the garment. Null when its middle (a drawstring's
 * eyelets) isn't on printable cloth.
 */
export function buildFitting({ fitting, scale, map, hosts }: { fitting: GarmentFitting; scale: PanelScale; map: SurfaceMap; hosts: readonly HostPart[] }): BuiltFitting | null {
  if (fitting.kind === 'drawstring') return buildDrawstring({ fitting, scale, map })
  if (fitting.kind === 'zip') return buildZip({ fitting, scale, map, hosts })
  return buildBeltLoops({ fitting, scale, map, hosts })
}

function empty(part: number): BuiltFitting {
  return { part, cloth: null, cord: null, metal: null, eyelets: [], teeth: [], aglets: [], dashes: [], shadow: null }
}

/** One eyelet, 12 mm across, its face up +y: a rolled metal ring round a hole. */
export const EYELET_PROFILE: readonly (readonly [number, number])[] = [
  [0.0027, -0.0002],
  [0.0027, 0.0009],
  [0.0031, 0.0015],
  [0.0042, 0.0017],
  [0.0054, 0.0013],
  [0.006, 0.0006],
  [0.006, 0],
]

export function eyeletShapes() {
  const ring = new LatheGeometry(
    EYELET_PROFILE.map(([r, h]) => new Vector2(r, h)),
    24,
  )
  // The dark hole the cord goes into.
  const hole = new CircleGeometry(0.0027, 16).rotateX(-Math.PI / 2).translate(0, 0.0003, 0)
  return { ring, hole, aglet: new CylinderGeometry(0.5, 0.5, 1, 10) }
}

function buildDrawstring({ fitting, scale, map }: { fitting: GarmentFitting; scale: PanelScale; map: SurfaceMap }): BuiltFitting | null {
  const middle = map.locate(fitting.panel, fitting.x, fitting.y)

  if (!middle) {
    return null
  }

  const built = empty(middle.part)
  const drop = (fitting.h ?? 0) / 1000
  const tubes: BufferGeometry[] = []
  const eyeletScale = EYELET_MM / 12

  for (const side of [-1, 1]) {
    const ex = fitting.x + (side * fitting.w) / 2 / scale.mmX
    const eye = frameAt({ map, panel: fitting.panel, x: ex, y: fitting.y, scale })

    if (!eye) {
      continue
    }

    built.eyelets.push(placed({ at: eye.point.clone().addScaledVector(eye.normal, 0.0002), along: eye.right, normal: eye.normal, size: [eyeletScale, 1, eyeletScale] }))

    // The cord: out of the eyelet, then down the cloth with a slight outward bow, and off past the hem.
    const points = [eye.point.clone().addScaledVector(eye.normal, 0.0012), eye.point.clone().addScaledVector(eye.normal, 0.0045).addScaledVector(eye.up, -0.004)]
    const count = steps(fitting.h ?? 0, 18)
    let last = points[1]!
    let walked = 0.004

    for (let k = 1; k < count; k += 1) {
      const t = k / (count - 1)
      const bow = side * Math.sin(Math.PI * t) * CORD_BOW * (fitting.h ?? 0)
      const hit = map.locate(fitting.panel, ex + bow / scale.mmX, fitting.y - (t * (fitting.h ?? 0)) / scale.mmY)
      const lift = CORD_RADIUS + 0.0012 + 0.003 * Math.sin(Math.PI * Math.min(1, t * 1.6))
      let next: Vector3

      if (hit && hit.part === middle.part && walked < drop) {
        next = new Vector3(...hit.point).addScaledVector(new Vector3(...hit.normal), lift)
      } else {
        // Off the cloth: it falls straight down, as far as it has left to hang.
        next = last.clone().add(new Vector3(0, -Math.max(0.002, drop / (count - 1)), 0))
      }

      walked += next.distanceTo(last)

      if (walked > drop + 0.004) {
        break
      }

      points.push(next)
      last = next
    }

    if (points.length < 3) {
      continue
    }

    const curve = new CatmullRomCurve3(points, false, 'centripetal')
    tubes.push(new TubeGeometry(curve, Math.min(64, points.length * 3), CORD_RADIUS, 6, false))
    // A metal tip on the end, along the cord's last stretch.
    const end = curve.getPointAt(1)
    const toward = curve.getTangentAt(1).normalize()
    const centre = end.clone().addScaledVector(toward, AGLET_LENGTH * 0.4)
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), toward)
    built.aglets.push(new Matrix4().compose(centre, q, new Vector3(CORD_RADIUS * 2.5, AGLET_LENGTH, CORD_RADIUS * 2.5)))
  }

  if (!built.eyelets.length) {
    return null
  }

  built.cord = tubes.length ? merged(tubes) : null
  return built
}

function buildZip({ fitting, scale, map, hosts }: { fitting: GarmentFitting; scale: PanelScale; map: SurfaceMap; hosts: readonly HostPart[] }): BuiltFitting | null {
  const middle = map.locate(fitting.panel, fitting.x, fitting.y)

  if (!middle) {
    return null
  }

  const built = empty(middle.part)
  const half = fitting.w / 2
  const tape = ZIP_TAPE_MM / 2
  // Millimetres along the zip from its start (top, or left) and across it, to the panel's millimetres.
  const mm = (along: number, across: number): Point2 => (fitting.across ? [-half + along, -across] : [across, half - along])
  const rows = steps(fitting.w, 8)
  const grid = Array.from({ length: rows }, (_, r) => [-tape, -tape / 3, tape / 3, tape].map((a) => mm((fitting.w * r) / (rows - 1), a)))
  const origin = { x: fitting.x, y: fitting.y }
  built.cloth = surfaceStrip({ map, hosts, panel: fitting.panel, origin, scale, part: middle.part, grid, lift: () => TAPE_LIFT })

  if (!built.cloth) {
    return null
  }

  const surface = (point: Point2) => {
    const hit = map.locate(fitting.panel, fitting.x + point[0] / scale.mmX, fitting.y + point[1] / scale.mmY)
    return hit && hit.part === middle.part ? hit : null
  }
  const lifted = (hit: SurfaceHit, by: number) => new Vector3(...hit.point).addScaledVector(new Vector3(...hit.normal), by)

  // The teeth: one on each side in turn, interlocking down the middle, from stop to stop.
  for (let along = 4, k = 0; along <= fitting.w - 4; along += TOOTH_PITCH_MM / 2, k += 1) {
    const a = surface(mm(along, 0))
    const b = surface(mm(along + 1, 0))
    if (!a || !b) continue
    const normal = new Vector3(...a.normal)
    const dir = new Vector3(...b.point).sub(new Vector3(...a.point))
    const side = new Vector3().crossVectors(normal, dir).normalize()
    const centre = lifted(a, TAPE_LIFT + TOOTH.high / 2).addScaledVector(side, (k % 2 ? 1 : -1) * 0.0009)
    built.teeth.push(box({ centre, along: dir, normal, size: [TOOTH.along, TOOTH.across, TOOTH.high] }))
  }

  // Topstitching down both edges of the tape.
  const run = (across: number) => {
    for (let along = 2; along + 3 <= fitting.w - 2; along += 4.6) {
      const a = surface(mm(along, across))
      const b = surface(mm(along + 3, across))
      if (a && b) built.dashes.push(dashMatrix({ a, b, lift: TAPE_LIFT + 0.0003 }))
    }
  }
  run(-tape + 3)
  run(tape - 3)

  // Stops at both ends, and the slider with its pull at the start, hanging down the cloth.
  const metal: BufferGeometry[] = []
  const part = (at: Point2, size: [number, number, number], lift: number, toward: Point2) => {
    const a = surface(at)
    const b = surface(toward)
    if (!a) return
    const normal = new Vector3(...a.normal)
    const dir = b ? new Vector3(...b.point).sub(new Vector3(...a.point)) : new Vector3(1, 0, 0)
    metal.push(new BoxGeometry(1, 1, 1).applyMatrix4(box({ centre: lifted(a, lift), along: dir, normal, size })))
  }
  const alongDir = (at: number): [Point2, Point2] => [mm(at, 0), mm(at + 1, 0)]
  const [startA, startB] = alongDir(2)
  part(startA, [0.003, 0.0075, 0.0018], TAPE_LIFT + 0.0009, startB)
  const [endA, endB] = alongDir(fitting.w - 3)
  part(endA, [0.004, 0.0075, 0.0018], TAPE_LIFT + 0.0009, endB)
  // The slider over the teeth near the start, and its pull hanging down the cloth (panel down).
  const [sliderA, sliderB] = alongDir(10)
  part(sliderA, [0.011, 0.0095, 0.0042], TAPE_LIFT + 0.0021, sliderB)
  const pullAt: Point2 = fitting.across ? [mm(10, 0)[0], mm(10, 0)[1] - 13] : mm(23, 0)
  const pullTo: Point2 = [pullAt[0], pullAt[1] - 1]
  part(pullAt, [0.021, 0.0068, 0.0013], TAPE_LIFT + 0.0042, pullTo)
  built.metal = metal.length ? merged(metal) : null

  const line = (across: number) => Array.from({ length: rows }, (_, r) => mm((fitting.w * r) / (rows - 1), across))
  built.shadow = edgeShadow({
    map,
    panel: fitting.panel,
    origin,
    scale,
    part: middle.part,
    edges: [
      { line: line(-tape), out: fitting.across ? [0, 1] : [-1, 0] },
      { line: line(tape), out: fitting.across ? [0, -1] : [1, 0] },
    ] as { line: Point2[]; out: Point2 }[],
    reach: 4,
    alpha: 0.32,
  })
  return built
}

function buildBeltLoops({ fitting, scale, map, hosts }: { fitting: GarmentFitting; scale: PanelScale; map: SurfaceMap; hosts: readonly HostPart[] }): BuiltFitting | null {
  const middle = map.locate(fitting.panel, fitting.x, fitting.y)

  if (!middle) {
    return null
  }

  const built = empty(middle.part)
  const h = fitting.h ?? 0
  const wide = LOOP_WIDE_MM / 2
  const rows = steps(h, 4)
  const strips: BufferGeometry[] = []
  const shadows: BufferGeometry[] = []
  // Stands off in the middle for a belt to pass under; sewn flat at both ends.
  const lift = (row: number) => {
    const t = row / (rows - 1)
    const stand = Math.min(1, Math.sin(Math.PI * t) * 1.6)
    return LOOP_FOOT + LOOP_STAND * Math.max(0, stand)
  }

  for (const offset of beltLoopOffsets(fitting)) {
    const origin = { x: fitting.x + offset / scale.mmX, y: fitting.y }
    const grid = Array.from({ length: rows }, (_, r) => [-wide, 0, wide].map((a): Point2 => [a, h / 2 - (h * r) / (rows - 1)]))
    const strip = surfaceStrip({ map, hosts, panel: fitting.panel, origin, scale, part: middle.part, grid, lift })

    if (!strip) {
      continue
    }

    strips.push(strip)
    const surface = (point: Point2) => {
      const hit = map.locate(fitting.panel, origin.x + point[0] / scale.mmX, origin.y + point[1] / scale.mmY)
      return hit && hit.part === middle.part ? hit : null
    }

    // A bar tack across each end: two close rows of thread.
    for (const end of [h / 2 - 3, h / 2 - 4.6, -h / 2 + 3, -h / 2 + 4.6]) {
      const a = surface([-wide + 1.5, end])
      const b = surface([wide - 1.5, end])
      if (a && b) built.dashes.push(dashMatrix({ a, b, lift: LOOP_FOOT + 0.0003 }))
    }

    const side = (x: number) => Array.from({ length: rows }, (_, r): Point2 => [x, h / 2 - (h * r) / (rows - 1)])
    const shadow = edgeShadow({
      map,
      panel: fitting.panel,
      origin,
      scale,
      part: middle.part,
      edges: [
        { line: side(-wide), out: [-1, 0] },
        { line: side(wide), out: [1, 0] },
        // Under the loop, where it stands off.
        { line: side(-wide * 0.2), out: [1, 0] },
      ],
      reach: 4,
      alpha: 0.35,
    })
    if (shadow) shadows.push(shadow)
  }

  if (!strips.length) {
    return null
  }

  built.cloth = strips.length === 1 ? strips[0]! : mergeWithAttributes(strips)
  built.shadow = shadows.length ? mergeWithAttributes(shadows) : null
  return built
}

/** Geometries with the same attributes as one, every attribute kept (the hosts' UVs, the shadows' colours). */
function mergeWithAttributes(parts: BufferGeometry[]) {
  const names = Object.keys(parts[0]!.attributes)
  const data = new Map(names.map((name) => [name, [] as number[]]))
  const indices: number[] = []

  for (const part of parts) {
    const offset = data.get('position')!.length / 3
    for (const name of names) {
      data.get(name)!.push(...Array.from(part.getAttribute(name).array))
    }
    indices.push(...Array.from(part.index!.array, (i) => i + offset))
    part.dispose()
  }

  const geometry = new BufferGeometry()
  for (const name of names) {
    geometry.setAttribute(name, new Float32BufferAttribute(data.get(name)!, parts[0]!.getAttribute(name).itemSize))
  }
  geometry.setIndex(indices)
  return geometry
}

/** Everything a built fitting holds, let go. */
export function disposeFitting(built: BuiltFitting | null | undefined) {
  built?.cloth?.dispose()
  built?.cord?.dispose()
  built?.metal?.dispose()
  built?.shadow?.dispose()
}
