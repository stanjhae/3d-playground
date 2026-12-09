import type { DrapedMesh } from '../cloth/drape-job.ts'
import { FABRICS } from './build-cloth.ts'
import { expandPieces } from './mirror.ts'
import type { CanonicalPattern, PatternFabric } from './pattern-document.ts'
import { trimHost } from './pattern-link-mesh.ts'
import { GLOBAL_STRAIN_MAX, type StrainScale } from './strain-legend.ts'

export { GLOBAL_STRAIN_MAX, type StrainScale, strainColor, strainLegend } from './strain-legend.ts'

/**
 * The strain map (Phase D, `docs/research/2d-to-3d.md`): how far the draped
 * cloth is stretched against its flat pattern, read from the drape we
 * already have. The draped mesh and the flat pieces share their topology
 * (each vertex keeps its flat position on its piece), so each triangle's
 * deformation gradient F maps its flat shape onto its draped one. The
 * larger singular value of F is the principal stretch; less one, as a
 * percentage, it is the strain CLO and Style3D show. No new simulation.
 *
 * Two scales, as CLO offers them:
 * - **Global**: one fixed scale for the whole garment, 0 to `GLOBAL_STRAIN_MAX`.
 * - **Fabric**: each piece against its own fabric's stretch limit
 *   (`fabricStretchLimit`), so a jersey at 12% reads calmer than a denim at 6%.
 */

/**
 * A fabric's stretch limit, as a fraction, from its drape parameters: its
 * stretch compliance, times its mass scale (which acts like the same scale
 * on compliance, `ClothFabric`), at 10% per 1e-6. Jersey (2e-6) comes out at
 * 20%, a plain woven at 10%, denim at 6% and canvas at 5%: in line with how
 * far each will give before it strains.
 */
export const LIMIT_PER_COMPLIANCE = 0.1 / 1e-6

export function fabricStretchLimit({ fabric }: { fabric: PatternFabric }): number {
  const params = FABRICS[fabric] ?? FABRICS.jersey
  return params.stretch * (params.massScale ?? 1) * LIMIT_PER_COMPLIANCE
}

type StrainMesh = Pick<DrapedMesh, 'positions' | 'flat' | 'indices'>

/**
 * Per triangle: its principal stretch less one (0 for cloth at its flat
 * size, 0.05 for 5% stretched, negative where it is only compressed).
 * Positions in metres, flat positions in millimetres. A triangle with no
 * flat area reads 0.
 */
export function triangleStrain({ positions, flat, indices }: StrainMesh): Float32Array {
  const out = new Float32Array(indices.length / 3)

  for (let t = 0; t < out.length; t += 1) {
    const a = indices[t * 3]!
    const b = indices[t * 3 + 1]!
    const c = indices[t * 3 + 2]!
    // Flat edges, metres.
    const u1 = (flat[b * 2]! - flat[a * 2]!) / 1000
    const v1 = (flat[b * 2 + 1]! - flat[a * 2 + 1]!) / 1000
    const u2 = (flat[c * 2]! - flat[a * 2]!) / 1000
    const v2 = (flat[c * 2 + 1]! - flat[a * 2 + 1]!) / 1000
    const det = u1 * v2 - u2 * v1

    if (Math.abs(det) < 1e-12) {
      continue
    }

    // Draped edges.
    const e1 = [positions[b * 3]! - positions[a * 3]!, positions[b * 3 + 1]! - positions[a * 3 + 1]!, positions[b * 3 + 2]! - positions[a * 3 + 2]!]
    const e2 = [positions[c * 3]! - positions[a * 3]!, positions[c * 3 + 1]! - positions[a * 3 + 1]!, positions[c * 3 + 2]! - positions[a * 3 + 2]!]
    // F = [e1 e2] · inverse([[u1 u2], [v1 v2]]): its two columns, Fu and Fv.
    const i00 = v2 / det
    const i01 = -u2 / det
    const i10 = -v1 / det
    const i11 = u1 / det
    const fu = [0, 1, 2].map((k) => e1[k]! * i00 + e2[k]! * i10)
    const fv = [0, 1, 2].map((k) => e1[k]! * i01 + e2[k]! * i11)
    // C = FᵀF; its larger eigenvalue is the principal stretch squared.
    const p = fu[0]! * fu[0]! + fu[1]! * fu[1]! + fu[2]! * fu[2]!
    const q = fu[0]! * fv[0]! + fu[1]! * fv[1]! + fu[2]! * fv[2]!
    const r = fv[0]! * fv[0]! + fv[1]! * fv[1]! + fv[2]! * fv[2]!
    const half = (p + r) / 2
    const largest = half + Math.sqrt(((p - r) / 2) ** 2 + q * q)
    out[t] = Math.sqrt(largest) - 1
  }

  return out
}

/**
 * Per vertex: the strain of the triangles round it, weighted by their flat
 * area, so the map shades smoothly as CLO's does. A uniform stretch reads
 * the same at every vertex as at every triangle.
 */
export function vertexStrain({ mesh, triangles = triangleStrain(mesh) }: { mesh: StrainMesh; triangles?: Float32Array }): Float32Array {
  const { flat, indices } = mesh
  const count = flat.length / 2
  const sum = new Float64Array(count)
  const weight = new Float64Array(count)

  for (let t = 0; t < triangles.length; t += 1) {
    const a = indices[t * 3]!
    const b = indices[t * 3 + 1]!
    const c = indices[t * 3 + 2]!
    const area = Math.abs((flat[b * 2]! - flat[a * 2]!) * (flat[c * 2 + 1]! - flat[a * 2 + 1]!) - (flat[c * 2]! - flat[a * 2]!) * (flat[b * 2 + 1]! - flat[a * 2 + 1]!)) / 2

    for (const v of [a, b, c]) {
      sum[v] = sum[v]! + triangles[t]! * area
      weight[v] = weight[v]! + area
    }
  }

  return Float32Array.from({ length: count }, (_, v) => (weight[v]! > 0 ? sum[v]! / weight[v]! : 0))
}

/**
 * Each mesh piece's stretch limit (a fraction), in the mesh's piece order:
 * its own fabric's, or its host's for a pocket or flap (cut from the same cloth),
 * jersey when neither says.
 */
export function pieceLimits({ pattern, pieceIds }: { pattern: CanonicalPattern; pieceIds: readonly string[] }): Float32Array {
  const fabrics = new Map(expandPieces({ pattern }).map((piece) => [piece.id, piece.fabric]))

  return Float32Array.from(pieceIds, (id) => {
    const fabric = fabrics.get(id) ?? fabrics.get(trimHost({ pattern, pieceId: id }) ?? '') ?? 'jersey'
    return fabricStretchLimit({ fabric })
  })
}

/**
 * Each vertex's place on the ramp, 0 (none) to 1 (the scale's top, or the
 * fabric's limit) and over. Compression reads 0.
 */
export function strainLevels({
  mesh,
  pattern,
  scale,
}: {
  mesh: StrainMesh & Pick<DrapedMesh, 'pieceOf' | 'pieceIds'>
  pattern: CanonicalPattern
  scale: StrainScale
}): Float32Array {
  const strain = vertexStrain({ mesh })
  const limits = scale === 'fabric' ? pieceLimits({ pattern, pieceIds: mesh.pieceIds }) : null

  return strain.map((value, v) => Math.max(0, value) / (limits ? limits[mesh.pieceOf[v]!]! : GLOBAL_STRAIN_MAX))
}
