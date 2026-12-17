import { useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LatheGeometry,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  RGBAFormat,
  Vector2,
  Vector3,
} from 'three'

import type { DrapedMesh } from '../../lib/cloth/drape-job'
import { clearStudioTrims, setStudioTrims } from '../../lib/export/studio-garment'
import type { CanonicalPattern, PatternPocket, PatternTrims as PatternTrimsBlock, PocketEdge } from '../../lib/pattern/pattern-document'
import { bandGeometry } from '../../lib/trims/trim-geometry'
import { findCuffs, findHem } from '../../lib/trims/neckline'
import { type Bary, baryPoint, flapPieceId, locate, locateButton, trimLayout } from '../../lib/pattern/trim-cloth'
import { FLAP_BUTTON_MM, flapButtonAt, flapShape, pocketStitchRuns } from '../../lib/pattern/trims'
import { EMPTY_TRIM_VIEW, useTrimView } from '../../lib/pattern/trim-view'
import type { Point2 } from '../../lib/pattern/triangulate'
import { UNFRAMED } from '../../lib/presented-bounds'

/**
 * Dresses the trims a drape carries. A pocket's cloth is in the drape
 * itself; this adds what a sewer adds on top: topstitching along its sewn
 * edges and a hem line along its open ones (one instanced mesh of thread
 * dashes for the whole garment), the folded lip of its open mouth, the
 * buttons, and a rib collar swept round the draped neckline. All of it
 * comes from the pattern's stored trims.
 */
const STITCH_INSET_MM = 5
const HEM_INSET_MM = 12
const FLAP_EDGE_INSET_MM = 4
const STITCH_PITCH_MM = 4.2
const DASH_MM = 2.7

type Seat = readonly [number, number, number]

/** Thread that shows on the cloth: dark on light cloth, light on dark. */
export function threadColorFor(color: string) {
  const base = new Color(color)
  const lum = 0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b
  return lum > 0.35 ? base.clone().multiplyScalar(0.45) : base.clone().lerp(new Color('#f4efe4'), 0.65)
}

/**
 * The trims' materials, shared by every dressing and kept. Disposing one
 * frees its shader program once nothing else uses it, so the next dressing
 * (every re-drape, every pocket added) compiled the thread, lip, button and
 * rib shaders again on the main thread: about a second on a slow phone.
 * Colour is a uniform, so one per colour shares the same programs; the
 * oldest are let go past a few dozen.
 */
const SHARED_MATERIALS = 48
const materials = new Map<string, MeshStandardMaterial>()

function trimMaterial(key: string, make: () => MeshStandardMaterial) {
  const kept = materials.get(key)

  if (kept) {
    materials.delete(key)
    materials.set(key, kept)
    return kept
  }

  const made = make()
  materials.set(key, made)

  if (materials.size > SHARED_MATERIALS) {
    const [oldest, material] = materials.entries().next().value!
    materials.delete(oldest)
    material.dispose()
  }

  return made
}

let ribNormals: DataTexture | null = null

/** A tangent-space normal map of vertical ribs, one per repeat (shared, like the materials). */
function ribNormalMap() {
  ribNormals ??= ribTexture()
  return ribNormals
}

function ribTexture() {
  const width = 32
  const data = new Uint8Array(width * 4)

  for (let x = 0; x < width; x += 1) {
    const slope = Math.cos((x / width) * Math.PI * 2) * 0.9
    const len = Math.hypot(slope, 1)
    data[x * 4] = Math.round(((-slope / len) * 0.5 + 0.5) * 255)
    data[x * 4 + 1] = 128
    data[x * 4 + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255)
    data[x * 4 + 3] = 255
  }

  const texture = new DataTexture(data, width, 1, RGBAFormat)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.needsUpdate = true
  return texture
}

type Surface = { point: Vector3; normal: Vector3 }

export function PatternTrims({ mesh, pattern, seat, color, studio, bands }: { mesh: DrapedMesh; pattern: CanonicalPattern; seat: Seat; color: string; studio: boolean; bands?: Pick<PatternTrimsBlock, 'cuffs' | 'hem'> | null }) {
  const group = useMemo(() => {
    const dressed = dressTrims({ mesh, pattern, seat, color })
    const banded = dressBands({ mesh, pattern, seat, color, bands: bands ?? {} })
    banded.meshes.forEach((band) => dressed.root.add(band))
    return { root: dressed.root, view: { ...dressed.view, cuffs: banded.cuffs, hem: banded.hem, cuffsRefusal: banded.cuffsRefusal, hemRefusal: banded.hemRefusal } }
  }, [bands, color, mesh, pattern, seat])

  // The studio's trims go into "3D model (GLB)" beside its garment (`export/garment-glb.ts`).
  useEffect(() => {
    if (!studio) {
      return
    }

    const { root } = group
    setStudioTrims({ root })
    return () => clearStudioTrims({ root })
  }, [group, studio])

  useEffect(() => {
    useTrimView.setState(group.view)
    return () => {
      useTrimView.setState(EMPTY_TRIM_VIEW)
      // Geometry only: the materials are shared and kept (`trimMaterial`).
      group.root.traverse((object) => {
        if (object instanceof Mesh) {
          object.geometry.dispose()
        }
      })
    }
  }, [group])

  return <primitive object={group.root} />
}

/**
 * Compiles the trims' shaders while the garment sits in Pattern mode, so the
 * first pocket, button or collar doesn't wait on them. A stand-in for each
 * kind of trim mesh, with the same shared materials, is compiled against the
 * scene's lights and let go; the programs stay with the materials.
 */
export function TrimWarmup({ color }: { color: string }) {
  const gl = useThree((state) => state.gl)
  const camera = useThree((state) => state.camera)
  const scene = useThree((state) => state.scene)
  const invalidate = useThree((state) => state.invalidate)

  useEffect(() => {
    const { cloth, thread, rib } = trimMaterials(color)
    const { button, hole } = buttonMaterials()
    // A tenth of a millimetre across: drawn, but too small to cover a pixel.
    const plane = new PlaneGeometry(0.0001, 0.0001)
    const box = new BoxGeometry(0.0001, 0.0001, 0.0001)
    const stand = new Group()
    stand.name = 'trim-warmup'
    // A speck at the origin, drawn for a few frames: the stage mustn't frame it.
    stand.userData[UNFRAMED] = true
    stand.add(new Mesh(plane, cloth), new Mesh(box, thread), new InstancedMesh(box, thread, 1), new Mesh(box, button), new Mesh(box, hole), new Mesh(plane, rib))
    stand.traverse((object) => {
      object.frustumCulled = false
    })
    let live = true
    let frame = 0
    const done = () => {
      scene.remove(stand)
      plane.dispose()
      box.dispose()
    }
    // Off the click's path: a while after the first drape has drawn. Compiled
    // against the scene's lights, then drawn for a few frames, since some
    // drivers (and software GL) finish a shader only at its first draw.
    const timer = setTimeout(() => {
      void gl
        .compileAsync(stand, camera, scene)
        .catch(() => {})
        .then(() => {
          if (!live) {
            return
          }

          scene.add(stand)
          let frames = 0
          const step = () => {
            frames += 1
            invalidate()

            if (frames < 3 && live) {
              frame = requestAnimationFrame(step)
            } else {
              done()
            }
          }
          frame = requestAnimationFrame(step)
        })
    }, 500)

    return () => {
      live = false
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      done()
    }
  }, [camera, color, gl, invalidate, scene])

  return null
}

/** The buttons' shared materials (the same on any garment). */
function buttonMaterials() {
  return {
    button: trimMaterial('button', () => new MeshStandardMaterial({ color: '#d9cdb4', roughness: 0.35, metalness: 0.05 })),
    hole: trimMaterial('button-hole', () => new MeshStandardMaterial({ color: '#3a3128', roughness: 0.9 })),
  }
}

/** The trims' shared materials for a garment colour. */
function trimMaterials(color: string) {
  return {
    cloth: trimMaterial(`cloth:${color}`, () => new MeshStandardMaterial({ color: new Color(color), roughness: 0.88, metalness: 0, side: DoubleSide })),
    thread: trimMaterial(`thread:${color}`, () => new MeshStandardMaterial({ color: threadColorFor(color), roughness: 0.6 })),
    rib: trimMaterial(`rib:${color}`, () => {
      const made = new MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, side: DoubleSide, normalMap: ribNormalMap() })
      made.normalScale.set(1.2, 1.2)
      return made
    }),
  }
}

/**
 * Ribbed cuffs and a ribbed hem band on a drape (client feedback, 15 Dec):
 * swept onto the draped cloth's own open edges (`findCuffs`, `findHem`), in
 * the scene's frame. A pattern takes cuffs when a piece has a cuff edge
 * (its sleeves), and a hem band when one has a hem.
 */
export function dressBands({ mesh, pattern, seat, color, bands }: { mesh: DrapedMesh; pattern: CanonicalPattern; seat: Seat; color: string; bands: Pick<PatternTrimsBlock, 'cuffs' | 'hem'> }) {
  const meshes: Mesh[] = []
  const hasRole = (role: 'cuff' | 'hem') => pattern.pieces.some((piece) => (piece.roles?.[role]?.length ?? 0) > 0)
  const out = { meshes, cuffs: 0, hem: false, cuffsRefusal: hasRole('cuff') ? null : 'This pattern has no sleeves for cuffs.', hemRefusal: hasRole('hem') ? null : 'This pattern has no hem for a hem band.' } as {
    meshes: Mesh[]
    cuffs: number
    hem: boolean
    cuffsRefusal: string | null
    hemRefusal: string | null
  }

  if (!bands.cuffs && !bands.hem) {
    return out
  }

  // The drape in the scene's frame, as one part for the open-edge finder.
  const positions = new Float32Array(mesh.positions.length)

  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = mesh.positions[i]! + seat[0]
    positions[i + 1] = mesh.positions[i + 1]! + seat[1]
    positions[i + 2] = mesh.positions[i + 2]! + seat[2]
  }

  const parts = [{ positions, index: mesh.indices }]

  for (const kind of ['cuffs', 'hem'] as const) {
    const band = bands[kind]

    if (!band || (kind === 'cuffs' ? out.cuffsRefusal : out.hemRefusal)) continue

    const found = kind === 'cuffs' ? findCuffs({ parts }) : findHem({ parts })

    if (!found.ok) {
      if (kind === 'cuffs') out.cuffsRefusal = 'The draped sleeve ends aren’t open edges here, so the cuffs can’t be knitted on.'
      else out.hemRefusal = 'The draped hem isn’t one open edge here, so the hem band can’t be knitted on.'
      continue
    }

    const { rib } = trimMaterials(band.color ?? color)
    found.edges.forEach((edge, k) => {
      const made = new Mesh(bandGeometry({ loop: edge.loop, along: edge.along, heightMm: band.height, gather: kind === 'cuffs' ? 0.1 : 0.05 }), rib)
      made.name = kind === 'cuffs' ? `trim-cuff-${k + 1}` : 'trim-hem-band'
      made.castShadow = true
      made.userData.printable = false
      made.raycast = () => {}
      meshes.push(made)
    })

    if (kind === 'cuffs') out.cuffs = found.edges.length
    else out.hem = true
  }

  return out
}

/** The trims' meshes on a drape, in the scene's frame (`seat` is where the drape sits). */
export function dressTrims({ mesh, pattern, seat, color }: { mesh: DrapedMesh; pattern: CanonicalPattern; seat: Seat; color: string }) {
  const root = new Group()
  root.name = 'pattern-trims'
  const view = { ...EMPTY_TRIM_VIEW }
  const trims = pattern.trims

  if (!trims) {
    return { root, view }
  }

  const layout = trimLayout({ mesh, pattern })
  const flat = { flat: mesh.flat, pieceOf: mesh.pieceOf, triangles: mesh.indices, pieceIds: mesh.pieceIds }
  // The body's axis, seen from above: "out" points away from it.
  let ax = 0
  let az = 0
  const count = mesh.positions.length / 3

  for (let i = 0; i < count; i += 1) {
    ax += mesh.positions[i * 3]!
    az += mesh.positions[i * 3 + 2]!
  }

  ax /= count || 1
  az /= count || 1

  const outward = (p: Vector3, n: Vector3) => (n.x * (p.x - ax) + n.z * (p.z - az) < 0 ? n.negate() : n)
  const at = (i: number) => new Vector3(mesh.positions[i * 3]!, mesh.positions[i * 3 + 1]!, mesh.positions[i * 3 + 2]!)
  const normalAt = (i: number) => new Vector3(mesh.normals[i * 3]!, mesh.normals[i * 3 + 1]!, mesh.normals[i * 3 + 2]!)
  const offset = new Vector3(seat[0], seat[1], seat[2])

  const surfaceAt = (bary: Bary): Surface => {
    const [x, y, z] = baryPoint(mesh.positions, bary)
    const point = new Vector3(x, y, z)
    const normal = new Vector3()

    for (let k = 0; k < 3; k += 1) {
      normal.addScaledVector(normalAt(bary.tri[k]), bary.weights[k])
    }

    outward(point, normal.normalize())
    return { point: point.add(offset), normal }
  }

  const { cloth, thread } = trimMaterials(color)
  const dashes: Matrix4[] = []

  /** Dashes of thread along a flat polyline on one piece, laid on its drape. */
  const stitchLine = (piece: number, line: readonly Point2[]) => {
    const cumulative = [0]

    for (let s = 1; s < line.length; s += 1) {
      cumulative.push(cumulative[s - 1]! + Math.hypot(line[s]![0] - line[s - 1]![0], line[s]![1] - line[s - 1]![1]))
    }

    const total = cumulative[cumulative.length - 1]!

    for (let d = 0; d + DASH_MM <= total; d += STITCH_PITCH_MM) {
      const at0 = locate(flat, piece, pointAlong(line, cumulative, d))
      const at1 = locate(flat, piece, pointAlong(line, cumulative, d + DASH_MM))

      if (!at0 || !at1) {
        continue
      }

      const s0 = surfaceAt(at0)
      const s1 = surfaceAt(at1)
      const along = s1.point.clone().sub(s0.point)
      const length = Math.max(along.length(), 0.0015)
      along.normalize()
      const side = new Vector3().crossVectors(s0.normal, along).normalize()
      const up = new Vector3().crossVectors(along, side)
      const centre = s0.point.clone().add(s1.point).multiplyScalar(0.5).addScaledVector(s0.normal, 0.0009)
      dashes.push(new Matrix4().compose(centre, new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(along, side, up)), new Vector3(length, 0.0007, 0.0006)))
    }
  }

  for (const entry of layout.pockets) {
    const { pocket } = entry

    for (const run of pocketStitchRuns(pocket, STITCH_INSET_MM)) {
      stitchLine(entry.piece, run)
    }

    for (const line of hemLines(pocket)) {
      stitchLine(entry.piece, line)
    }

    // The open mouth has thickness: a folded lip of cloth along it.
    const lip = lipGeometry({ ring: entry.ring, sewn: entry.sewn, at, normalAt, outward, offset })

    if (lip) {
      const lipMesh = new Mesh(lip, cloth)
      lipMesh.name = 'trim-pocket-lip'
      root.add(lipMesh)
    }

    view.pockets += 1
    const flap = flapShape(pocket)
    const flapPiece = mesh.pieceIds.indexOf(flapPieceId(pocket.id))

    if (flap && flapPiece >= 0) {
      // The seam it hangs from, and an edge stitch round its free edges.
      for (const run of [...pocketStitchRuns(flap, STITCH_INSET_MM), ...pocketStitchRuns({ ...flap, sewn: ['right', 'bottom', 'left'] }, FLAP_EDGE_INSET_MM)]) {
        stitchLine(flapPiece, run)
      }

      const buttonAt = flapButtonAt(pocket)
      const bary = buttonAt ? locate(flat, flapPiece, buttonAt) : null

      if (bary) {
        const { point, normal } = surfaceAt(bary)
        const made = buttonModel({ name: `trim-flap-button-${pocket.id}`, sizeMm: FLAP_BUTTON_MM, thread })
        made.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), normal)
        made.position.copy(point).addScaledVector(normal, 0.0008)
        root.add(made)
        view.buttons += 1
      }

      view.flaps += 1
    }
  }

  for (const button of trims.buttons ?? []) {
    const bary = locateButton({ mesh: flat, pattern, button })

    if (!bary) {
      continue
    }

    const { point, normal } = surfaceAt(bary)
    const made = buttonModel({ name: `trim-button-${button.id}`, sizeMm: button.size, thread })
    made.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), normal)
    made.position.copy(point).addScaledVector(normal, 0.0008)
    root.add(made)
    view.buttons += 1
  }

  if (trims.collar && layout.neckLoop.length > 3) {
    const collar = ribCollar({ loop: layout.neckLoop, at, offset, heightMm: trims.collar.height, color })

    if (collar) {
      root.add(collar)
      view.collar = true
    }
  }

  if (dashes.length) {
    const instanced = new InstancedMesh(new BoxGeometry(1, 1, 1), thread, dashes.length)
    dashes.forEach((matrix, k) => instanced.setMatrixAt(k, matrix))
    instanced.instanceMatrix.needsUpdate = true
    // Bounds over the placed dashes, not the unit cube they share: culling,
    // and anything that measures the object (`Box3.setFromObject`), read these.
    instanced.computeBoundingBox()
    instanced.computeBoundingSphere()
    instanced.name = 'trim-topstitch'
    root.add(instanced)
    view.stitches = dashes.length
  }

  // Trims aren't printed on, and the cloth picker passes through them.
  root.traverse((object) => {
    object.userData.printable = false
    object.raycast = () => {}
  })

  return { root, view }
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

/** A hem stitch inside each open straight edge of a pocket. */
function hemLines(pocket: PatternPocket): Point2[][] {
  const x0 = pocket.x - pocket.w / 2 + 3
  const x1 = pocket.x + pocket.w / 2 - 3
  const y0 = pocket.y - pocket.h / 2 + 3
  const y1 = pocket.y + pocket.h / 2 - 3
  const r = pocket.r ?? 0
  const lines: Partial<Record<PocketEdge, Point2[]>> = {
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

  return (['top', 'right', 'bottom', 'left'] as const).filter((edge) => !pocket.sewn.includes(edge)).map((edge) => lines[edge]!)
}

/** A folded band along each open run of the pocket's ring, one sewn particle past each end. */
function lipGeometry({
  ring,
  sewn,
  at,
  normalAt,
  outward,
  offset,
}: {
  ring: Uint32Array
  sewn: Uint8Array
  at: (i: number) => Vector3
  normalAt: (i: number) => Vector3
  outward: (p: Vector3, n: Vector3) => Vector3
  offset: Vector3
}) {
  const n = ring.length
  const start = Array.from(sewn).findIndex((flag) => flag === 1)

  if (n < 2 || start < 0) {
    return null
  }

  const triangles: number[] = []
  let run: number[] = []

  const flush = () => {
    for (let k = 1; k < run.length; k += 1) {
      const [a, b] = [run[k - 1]!, run[k]!].map((i) => {
        const p = at(i)
        const normal = outward(p, normalAt(i).normalize())
        p.add(offset)
        return { outer: p.clone().addScaledVector(normal, 0.0012), inner: p.clone().addScaledVector(normal, -0.0035) }
      }) as [{ outer: Vector3; inner: Vector3 }, { outer: Vector3; inner: Vector3 }]
      triangles.push(...a.outer.toArray(), ...b.outer.toArray(), ...b.inner.toArray())
      triangles.push(...a.outer.toArray(), ...b.inner.toArray(), ...a.inner.toArray())
    }

    run = []
  }

  // Walk once round from a sewn particle, so every open run is whole.
  for (let step = 1; step <= n; step += 1) {
    const k = (start + step) % n

    if (sewn[k] === 0) {
      if (run.length === 0) {
        run.push(ring[(k - 1 + n) % n]!)
      }

      run.push(ring[k]!)
    } else if (run.length > 0) {
      run.push(ring[k]!)
      flush()
    }
  }

  if (triangles.length === 0) {
    return null
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(triangles, 3))
  geometry.computeVertexNormals()
  return geometry
}

/** A lathe-turned four-hole button, `sizeMm` across, cross-stitched on; its parts named after it. */
function buttonModel({ name, sizeMm, thread }: { name: string; sizeMm: number; thread: Material }) {
  const s = sizeMm / 15
  const button = new Group()
  button.name = name
  const profile = [
    [0, 0.0012],
    [0.0045, 0.0011],
    [0.0062, 0.0019],
    [0.0072, 0.0016],
    [0.0074, 0.0004],
    [0.0068, 0],
  ].map(([r, h]) => new Vector2(r! * s, h!))
  // Parts are named so the model download (GLB) reads as a button, not as anonymous meshes.
  const body = new Mesh(new LatheGeometry(profile, 40), buttonMaterials().button)
  body.name = `${name}-body`
  button.add(body)
  const holeMaterial = buttonMaterials().hole

  for (const [hx, hz] of [
    [0.0018, 0.0018],
    [-0.0018, 0.0018],
    [0.0018, -0.0018],
    [-0.0018, -0.0018],
  ] as const) {
    const hole = new Mesh(new CylinderGeometry(0.0007 * s, 0.0007 * s, 0.0004, 12), holeMaterial)
    hole.name = `${name}-hole`
    hole.position.set(hx * s, 0.00125, hz * s)
    button.add(hole)
  }

  for (const angle of [Math.PI / 4, -Math.PI / 4]) {
    const bar = new Mesh(new BoxGeometry(0.0052 * s, 0.0005, 0.0006), thread)
    bar.name = `${name}-thread`
    bar.position.y = 0.0014
    bar.rotation.y = angle
    button.add(bar)
  }

  return button
}

/** A rib band swept round the draped neckline, standing `heightMm` tall. */
function ribCollar({ loop, at, offset, heightMm, color }: { loop: Uint32Array; at: (i: number) => Vector3; offset: Vector3; heightMm: number; color: string }) {
  const raw: Vector3[] = []

  for (const i of loop) {
    const p = at(i).add(offset)

    // Corners welded at the shoulders appear twice.
    if (!raw.length || raw[raw.length - 1]!.distanceTo(p) > 0.002) {
      raw.push(p)
    }
  }

  if (raw.length > 1 && raw[0]!.distanceTo(raw[raw.length - 1]!) < 0.002) {
    raw.pop()
  }

  if (raw.length < 4) {
    return null
  }

  const curve = new CatmullRomCurve3(raw, true, 'centripetal')
  const samples = 180
  const points = curve.getSpacedPoints(samples)
  const centre = points.reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(1 / points.length)
  const h = heightMm / 1000
  // The rib's cross-section, (out, up) metres: from inside the neck, over the top, to outside.
  const profile: [number, number][] = [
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
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  let walked = 0

  for (let s = 0; s <= samples; s += 1) {
    const p = points[s % samples]!
    const tangent = curve.getTangentAt(s / samples)
    const out = new Vector3(p.x - centre.x, 0, p.z - centre.z).normalize()
    // A rib stands up from the neckline, leaning in a little, and square to
    // it: down a V's sides (or where the neck climbs to a shoulder) world up
    // runs nearly along the neckline, and a band stood on it twisted.
    const lean = new Vector3(0, 1, 0).addScaledVector(out, -0.25)
    const up = lean.addScaledVector(tangent, -lean.dot(tangent)).normalize()
    const outward = new Vector3().crossVectors(tangent, up).normalize()

    if (outward.dot(out) < 0) {
      outward.negate()
    }

    if (s > 0) {
      walked += points[s % samples]!.distanceTo(points[s - 1]!)
    }

    for (let k = 0; k < profile.length; k += 1) {
      const [o, u] = profile[k]!
      const v = p.clone().addScaledVector(outward, o).addScaledVector(up, u)
      positions.push(v.x, v.y, v.z)
      // One rib every 3.5 mm round the neck.
      uvs.push(walked / 0.0035, k / (profile.length - 1))
    }
  }

  const ring = profile.length

  for (let s = 0; s < samples; s += 1) {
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
  const { rib } = trimMaterials(color)
  const collar = new Mesh(geometry, rib)
  collar.name = 'trim-collar'
  collar.castShadow = true
  return collar
}
