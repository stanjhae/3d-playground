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
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  RGBAFormat,
  Vector2,
  Vector3,
} from 'three'

import type { DrapedMesh } from '../../lib/cloth/drape-job'
import { type Bary, type TrimSpec, baryPoint, locate, pocketOutline } from '../../lib/pattern/trims'
import type { Point2 } from '../../lib/pattern/triangulate'

/**
 * SPIKE (spike/pattern-trims): dresses the trims the drape carries. The
 * pocket's cloth is in the drape itself; this adds what a sewer adds on
 * top of it: the hemmed top edge (its thickness), topstitching, a button
 * at a panel point, and the rib collar swept round the draped neckline.
 */
const STITCH_INSET_MM = 5
const STITCH_PITCH_MM = 4.2
const DASH_MM = 2.7

type Seat = readonly [number, number, number]

function threadFor(color: Color) {
  const lum = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b
  return lum > 0.35 ? color.clone().multiplyScalar(0.45) : color.clone().lerp(new Color('#f4efe4'), 0.65)
}

/** A tangent-space normal map of vertical ribs: one rib per texel row repeat. */
function ribNormalMap() {
  const width = 32
  const data = new Uint8Array(width * 4)

  for (let x = 0; x < width; x += 1) {
    const slope = Math.cos((x / width) * Math.PI * 2) * 0.9
    const nx = -slope
    const nz = 1
    const len = Math.hypot(nx, nz)
    data[x * 4] = Math.round(((nx / len) * 0.5 + 0.5) * 255)
    data[x * 4 + 1] = 128
    data[x * 4 + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255)
    data[x * 4 + 3] = 255
  }

  const texture = new DataTexture(data, width, 1, RGBAFormat)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.needsUpdate = true
  return texture
}

function surfaceAt(mesh: DrapedMesh, at: Bary, seat: Seat) {
  const [x, y, z] = baryPoint(mesh.positions, at)
  const n = new Vector3()

  for (let k = 0; k < 3; k += 1) {
    const i = at.tri[k]
    n.x += at.weights[k] * mesh.normals[i * 3]!
    n.y += at.weights[k] * mesh.normals[i * 3 + 1]!
    n.z += at.weights[k] * mesh.normals[i * 3 + 2]!
  }

  // The front faces the camera (+z): keep normals pointing outward.
  if (n.z < 0) {
    n.negate()
  }

  return { point: new Vector3(x + seat[0], y + seat[1], z + seat[2]), normal: n.normalize() }
}

function pointAlong(line: Point2[], cumulative: number[], d: number): Point2 {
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

/** Dashes of thread along a flat polyline on one piece, laid on its drape. */
function stitchLine(mesh: DrapedMesh, piece: number, line: Point2[], seat: Seat, out: Matrix4[]) {
  const flat = { flat: mesh.flat, pieceOf: mesh.pieceOf, triangles: mesh.indices }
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

    const s0 = surfaceAt(mesh, at0, seat)
    const s1 = surfaceAt(mesh, at1, seat)
    const along = s1.point.clone().sub(s0.point)
    const length = Math.max(along.length(), 0.0015)
    along.normalize()
    const normal = s0.normal
    const side = new Vector3().crossVectors(normal, along).normalize()
    const up = new Vector3().crossVectors(along, side)
    const basis = new Matrix4().makeBasis(along, side, up)
    const centre = s0.point.clone().add(s1.point).multiplyScalar(0.5).addScaledVector(normal, 0.0009)
    out.push(new Matrix4().compose(centre, new Quaternion().setFromRotationMatrix(basis), new Vector3(length, 0.0007, 0.0006)))
  }
}

export function PatternTrims({ mesh, spec, seat, color }: { mesh: DrapedMesh; spec: TrimSpec; seat: Seat; color: string }) {
  const group = useMemo(() => {
    const layout = mesh.trims
    const root = new Group()
    root.name = 'pattern-trims'

    if (!layout) {
      return root
    }

    const base = new Color(color)
    const cloth = new MeshStandardMaterial({ color: base, roughness: 0.88, metalness: 0, side: DoubleSide })
    const thread = new MeshStandardMaterial({ color: threadFor(base), roughness: 0.6 })
    const dashes: Matrix4[] = []

    if (spec.pocket) {
      const pocket = spec.pocket
      // Topstitch: sides and bottom, inset from the sewn edge, and the hem line across the top.
      const inset = pocketOutline({
        cx: pocket.cx,
        top: pocket.top - STITCH_INSET_MM,
        width: pocket.width - STITCH_INSET_MM * 2,
        depth: pocket.depth - STITCH_INSET_MM * 2,
        radius: Math.max(2, pocket.radius - STITCH_INSET_MM),
      })
      stitchLine(mesh, layout.pocketPiece, inset, seat, dashes)
      const hemY = pocket.top - 16
      stitchLine(mesh, layout.pocketPiece, [[pocket.cx - pocket.width / 2 + 3, hemY], [pocket.cx + pocket.width / 2 - 3, hemY]], seat, dashes)

      // The hemmed top edge has thickness: a folded lip of cloth along it.
      const top = [...layout.pocketRing].filter((_, k) => !layout.pocketSewn[k])
      const lip: number[] = []
      const ordered = top
        .map((i) => ({ i, x: mesh.positions[i * 3]! }))
        .sort((a, b) => a.x - b.x)
        .map((entry) => entry.i)

      for (let k = 1; k < ordered.length; k += 1) {
        const quad = [ordered[k - 1]!, ordered[k]!].map((i) => {
          const p = new Vector3(mesh.positions[i * 3]! + seat[0], mesh.positions[i * 3 + 1]! + seat[1], mesh.positions[i * 3 + 2]! + seat[2])
          const n = new Vector3(mesh.normals[i * 3]!, mesh.normals[i * 3 + 1]!, mesh.normals[i * 3 + 2]!)
          if (n.z < 0) n.negate()
          return { outer: p.clone().addScaledVector(n, 0.0012), inner: p.clone().addScaledVector(n, -0.0035) }
        })
        lip.push(...quad[0]!.outer.toArray(), ...quad[1]!.outer.toArray(), ...quad[1]!.inner.toArray())
        lip.push(...quad[0]!.outer.toArray(), ...quad[1]!.inner.toArray(), ...quad[0]!.inner.toArray())
      }

      const lipGeometry = new BufferGeometry()
      lipGeometry.setAttribute('position', new Float32BufferAttribute(lip, 3))
      lipGeometry.computeVertexNormals()
      root.add(new Mesh(lipGeometry, cloth))
    }

    if (spec.button) {
      const flat = { flat: mesh.flat, pieceOf: mesh.pieceOf, triangles: mesh.indices }
      const point: Point2 = [spec.button.x, spec.button.y]
      // The pocket is the outer layer where it covers the front.
      const at = (spec.pocket ? locate(flat, layout.pocketPiece, point) : null) ?? locate(flat, layout.frontPiece, point)

      if (at) {
        const { point: p, normal } = surfaceAt(mesh, at, seat)
        const button = new Group()
        const profile = [
          [0, 0.0012],
          [0.0045, 0.0011],
          [0.0062, 0.0019],
          [0.0072, 0.0016],
          [0.0074, 0.0004],
          [0.0068, 0],
        ].map(([r, h]) => new Vector2(r, h))
        const body = new Mesh(new LatheGeometry(profile, 40), new MeshStandardMaterial({ color: '#d9cdb4', roughness: 0.35, metalness: 0.05 }))
        button.add(body)

        for (const [hx, hz] of [
          [0.0018, 0.0018],
          [-0.0018, 0.0018],
          [0.0018, -0.0018],
          [-0.0018, -0.0018],
        ] as const) {
          const hole = new Mesh(new CylinderGeometry(0.0007, 0.0007, 0.0004, 12), new MeshStandardMaterial({ color: '#3a3128', roughness: 0.9 }))
          hole.position.set(hx, 0.00125, hz)
          button.add(hole)
        }

        // Cross-stitched thread through the holes.
        for (const angle of [Math.PI / 4, -Math.PI / 4]) {
          const bar = new Mesh(new BoxGeometry(0.0052, 0.0005, 0.0006), thread)
          bar.position.y = 0.0014
          bar.rotation.y = angle
          button.add(bar)
        }

        button.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), normal)
        button.position.copy(p).addScaledVector(normal, 0.0008)
        button.name = 'trim-button'
        root.add(button)
      }
    }

    if (spec.collar && layout.neckLoop.length > 3) {
      const raw: Vector3[] = []

      for (const i of layout.neckLoop) {
        const p = new Vector3(mesh.positions[i * 3]! + seat[0], mesh.positions[i * 3 + 1]! + seat[1], mesh.positions[i * 3 + 2]! + seat[2])

        // Corners welded at the shoulders appear twice.
        if (!raw.length || raw[raw.length - 1]!.distanceTo(p) > 0.002) {
          raw.push(p)
        }
      }

      if (raw[0]!.distanceTo(raw[raw.length - 1]!) < 0.002) {
        raw.pop()
      }

      const curve = new CatmullRomCurve3(raw, true, 'centripetal')
      const samples = 180
      const points = curve.getSpacedPoints(samples)
      const centre = points.reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(1 / points.length)
      const h = spec.collar.height / 1000
      // The rib's cross-section: (out, up) metres, from inside the neck round the top to outside.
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
        // A rib stands up from the neckline, leaning in a little.
        const up = new Vector3(0, 1, 0).addScaledVector(out, -0.25).normalize()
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
      const rib = new MeshStandardMaterial({ color: base, roughness: 0.92, metalness: 0, side: DoubleSide, normalMap: ribNormalMap() })
      rib.normalScale.set(1.2, 1.2)
      const collar = new Mesh(geometry, rib)
      collar.name = 'trim-collar'
      collar.castShadow = true
      root.add(collar)
    }

    if (dashes.length) {
      const instanced = new InstancedMesh(new BoxGeometry(1, 1, 1), thread, dashes.length)
      dashes.forEach((m, k) => instanced.setMatrixAt(k, m))
      instanced.instanceMatrix.needsUpdate = true
      instanced.name = 'trim-topstitch'
      root.add(instanced)
    }

    root.traverse((object) => {
      object.userData.printable = false
    })
    return root
  }, [color, mesh, seat, spec])

  useEffect(
    () => () =>
      group.traverse((object) => {
        if (object instanceof Mesh) {
          object.geometry.dispose()
        }
      }),
    [group],
  )

  return <primitive object={group} />
}
