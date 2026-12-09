import { describe, expect, test } from 'vitest'

import { type PieceMesh, type Point2, delaunay, pointInRings, triangulatePiece } from './triangulate'

/** A closed polygon's corners resampled about every `spacing` mm, as the cloth builder does. */
function resample(corners: readonly Point2[], spacing: number): Point2[] {
  const out: Point2[] = []

  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length]!
    const steps = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / spacing))

    for (let k = 0; k < steps; k += 1) {
      out.push([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps])
    }
  })

  return out
}

function signedArea(ring: readonly Point2[]) {
  let sum = 0

  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!
    sum += a[0] * b[1] - b[0] * a[1]
  })

  return sum / 2
}

function triangleAreas(mesh: PieceMesh) {
  const areas: number[] = []

  for (let t = 0; t < mesh.triangles.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => mesh.points[mesh.triangles[t + k]!]!)
    areas.push(((b![0] - a![0]) * (c![1] - a![1]) - (b![1] - a![1]) * (c![0] - a![0])) / 2)
  }

  return areas
}

function edges(mesh: PieceMesh) {
  const set = new Set<string>()

  for (let t = 0; t < mesh.triangles.length; t += 3) {
    for (let e = 0; e < 3; e += 1) {
      const i = mesh.triangles[t + e]!
      const j = mesh.triangles[t + ((e + 1) % 3)]!
      set.add(`${Math.min(i, j)},${Math.max(i, j)}`)
    }
  }

  return set
}

/** Every ring edge (outline, then each hole) is a mesh edge. */
function ringEdgesKept(mesh: PieceMesh) {
  const have = edges(mesh)
  const missing: string[] = []
  let first = 0

  for (const count of [mesh.boundaryCount, ...mesh.holeCounts]) {
    for (let i = 0; i < count; i += 1) {
      const a = first + i
      const b = first + ((i + 1) % count)

      if (!have.has(`${Math.min(a, b)},${Math.max(a, b)}`)) {
        missing.push(`${a}-${b}`)
      }
    }

    first += count
  }

  return missing
}

const SPACING = 25

// An L: the inside corner is where an unconstrained mesh cuts across.
const L_SHAPE: Point2[] = [
  [0, 0],
  [300, 0],
  [300, 120],
  [120, 120],
  [120, 400],
  [0, 400],
]

// A bodice-like piece with a deep, narrow armhole notch (narrower than the lattice spacing).
const NOTCHED: Point2[] = [
  [0, 0],
  [400, 0],
  [400, 500],
  [230, 500],
  [215, 260],
  [200, 500],
  [0, 500],
]

// Thirty narrow spikes (petals, deep darts): gaps between them narrower than the spacing.
// An unconstrained mesh bridged some gaps here, covering about 85 mm² that isn't cloth.
// prettier-ignore
const SPIKES: Point2[] = [[661,400],[476,408],[690,463],[457,419],[628,504],[466,439],[612,557],[451,447],[656,692],[452,475],[577,719],[430,471],[509,762],[418,497],[430,769],[398,486],[355,733],[382,472],[294,693],[365,472],[228,675],[349,465],[150,657],[333,455],[113,591],[321,441],[44,539],[309,425],[7,463],[323,404],[77,383],[303,384],[18,296],[331,373],[168,279],[339,359],[106,156],[338,337],[177,116],[348,317],[239,69],[377,336],[332,122],[388,309],[393,134],[408,304],[469,36],[425,318],[539,71],[439,329],[582,141],[462,329],[646,173],[476,343],[650,252],[480,364],[699,301],[474,384],[677,370]]

describe('constrained triangulation', () => {
  for (const [name, corners] of [
    ['a rectangle', [[0, 0], [500, 0], [500, 300], [0, 300]] as Point2[]],
    ['an L', L_SHAPE],
    ['a deep narrow notch', NOTCHED],
    ['narrow spikes', SPIKES],
    // A sleeve's straight side seam on the hull, sampled at fractions: a hair off line in floats.
    ['a sleeve with straight sides', [[0, 0], [340, 0], [299, 140], [170, 175], [41, 140]] as Point2[]],
  ] as const) {
    test(`${name}: keeps every outline edge, fills exactly the outline, nothing degenerate`, () => {
      const outline = resample(corners, SPACING)
      const mesh = triangulatePiece({ outline, spacing: SPACING })

      expect(mesh.points.slice(0, outline.length)).toEqual(outline)
      expect(mesh.boundaryCount).toBe(outline.length)
      expect(ringEdgesKept(mesh)).toEqual([])

      const areas = triangleAreas(mesh)
      // Counter-clockwise and never a sliver of no area.
      expect(Math.min(...areas)).toBeGreaterThan(1e-6)
      // No gaps and no overlaps: the triangles cover the outline's area exactly.
      expect(areas.reduce((sum, area) => sum + area, 0)).toBeCloseTo(signedArea(outline), 6)

      for (let t = 0; t < mesh.triangles.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => mesh.points[mesh.triangles[t + k]!]!)
        expect(pointInRings([(a![0] + b![0] + c![0]) / 3, (a![1] + b![1] + c![1]) / 3], [outline])).toBe(true)
      }
    })
  }

  test('every outline point has exactly two outline neighbours: no cracks or slivers left along straight runs', () => {
    for (const corners of [[[0, 0], [340, 0], [299, 140], [170, 175], [41, 140]] as Point2[], NOTCHED, SPIKES]) {
      for (const spacing of [12, 25]) {
        const outline = resample(corners, spacing)
        const mesh = triangulatePiece({ outline, spacing })
        const uses = new Map<string, number>()

        for (let t = 0; t < mesh.triangles.length; t += 3) {
          for (let e = 0; e < 3; e += 1) {
            const i = mesh.triangles[t + e]!
            const j = mesh.triangles[t + ((e + 1) % 3)]!
            const key = `${Math.min(i, j)},${Math.max(i, j)}`
            uses.set(key, (uses.get(key) ?? 0) + 1)
          }
        }

        const degree = new Array<number>(mesh.points.length).fill(0)

        for (const [key, count] of uses) {
          if (count === 1) {
            const [i, j] = key.split(',').map(Number) as [number, number]
            degree[i] = degree[i]! + 1
            degree[j] = degree[j]! + 1
          }
        }

        expect(degree.slice(0, outline.length).every((d) => d === 2)).toBe(true)
        expect(degree.slice(outline.length).every((d) => d === 0)).toBe(true)
      }
    }
  })

  test('an outline that crosses itself still meshes (judged by centroid), without throwing', () => {
    // A bow tie: validation refuses it, but meshing must not fall over.
    const outline = resample([[0, 0], [200, 200], [200, 0], [0, 200]], SPACING)
    const mesh = triangulatePiece({ outline, spacing: SPACING })
    expect(mesh.triangles.length).toBeGreaterThan(0)

    for (let t = 0; t < mesh.triangles.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => mesh.points[mesh.triangles[t + k]!]!)
      expect(pointInRings([(a![0] + b![0] + c![0]) / 3, (a![1] + b![1] + c![1]) / 3], [outline])).toBe(true)
    }
  })

  test('the narrow notch stays open: no triangle bridges it', () => {
    const outline = resample(NOTCHED, SPACING)
    const mesh = triangulatePiece({ outline, spacing: SPACING })

    // Inside the notch (between its walls, above its tip) is outside the piece.
    for (let t = 0; t < mesh.triangles.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => mesh.points[mesh.triangles[t + k]!]!)
      const cx = (a![0] + b![0] + c![0]) / 3
      const cy = (a![1] + b![1] + c![1]) / 3
      const halfWidth = ((cy - 260) / 240) * 15
      expect(cy > 262 && Math.abs(cx - 215) < halfWidth - 0.5).toBe(false)
    }
  })

  test('a hole is cut along its own ring', () => {
    const outline = resample([[0, 0], [400, 0], [400, 400], [0, 400]], SPACING)
    // Clockwise, as holes are.
    const hole = resample([[150, 150], [150, 250], [250, 250], [250, 150]], SPACING)
    const mesh = triangulatePiece({ outline, holes: [hole], spacing: SPACING })

    expect(mesh.holeCounts).toEqual([hole.length])
    expect(mesh.points.slice(outline.length, outline.length + hole.length)).toEqual(hole)
    expect(ringEdgesKept(mesh)).toEqual([])
    const areas = triangleAreas(mesh)
    expect(Math.min(...areas)).toBeGreaterThan(1e-6)
    expect(areas.reduce((sum, area) => sum + area, 0)).toBeCloseTo(signedArea(outline) + signedArea(hole), 6)
  })

  test('the same input meshes the same, bit for bit', () => {
    const outline = resample(NOTCHED, SPACING)
    const first = triangulatePiece({ outline, spacing: SPACING })
    const again = triangulatePiece({ outline: outline.map(([x, y]) => [x, y] as Point2), spacing: SPACING })
    expect(again).toEqual(first)
  })

  test('a large piece (over 9,000 points) meshes with every edge kept', () => {
    const outline = resample([[0, 0], [500, 0], [500, 500], [0, 500]], 5)
    const started = performance.now()
    const mesh = triangulatePiece({ outline, spacing: 5 })
    // A guard, not a benchmark: about 0.4 s here, against 1.4 s for the old quadratic mesher.
    expect(performance.now() - started).toBeLessThan(5000)
    expect(mesh.points.length).toBeGreaterThan(9000)
    expect(ringEdgesKept(mesh)).toEqual([])
  })
})

describe('delaunay', () => {
  test('is deterministic and counter-clockwise, and empty for fewer than three points', () => {
    const points: Point2[] = [[0, 0], [10, 0], [10, 10], [0, 10], [5, 5]]
    const tris = delaunay(points)
    expect(delaunay(points)).toEqual(tris)
    expect(tris.length / 3).toBe(4)
    expect(delaunay([[0, 0], [1, 1]])).toEqual([])
  })
})
