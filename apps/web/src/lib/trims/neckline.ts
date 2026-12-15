/**
 * The neckline of a ready-made garment, for a collar to be sewn to: the
 * open edge round the neck, found from the model's own edges. Its pieces
 * are welded where they meet (a few millimetres), the edges left with one
 * face are walked into loops, and the neck is the highest loop that goes
 * round the body's axis, on a garment that also has arm openings above its
 * middle or long sleeves hanging beside it (so a waistband is never taken
 * for one). A garment whose cloth has thickness all round (no free edges)
 * or whose hood is sewn into the neck has none, and says so.
 */

export type NeckPart = {
  /** Positions in the garment's frame, xyz. */
  positions: ArrayLike<number>
  index: ArrayLike<number> | null
}

export type Neckline =
  | {
      ok: true
      /** Round the neck from the front centre, always turning the same way. */
      loop: [number, number, number][]
      /** Metres round. */
      length: number
      /** The body's axis, seen from above (x, z). */
      axis: [number, number]
    }
  | { ok: false; reason: 'no-open-edges' | 'no-neck' }

const WELD_M = 0.003
/** How far beside the body's axis a long sleeve's cuff hangs, at least (a trouser leg's hem is under the body, about 0.1 m out). */
const ARM_BESIDE_M = 0.22

export function findNeckline({ parts }: { parts: readonly NeckPart[] }): Neckline {
  const ids = new Map<string, number>()
  const points: [number, number, number][] = []
  const edges = new Map<string, number>()
  let minY = Infinity
  let maxY = -Infinity
  let sx = 0
  let sz = 0
  let count = 0

  for (const part of parts) {
    const welded: number[] = []

    for (let i = 0; i < part.positions.length; i += 3) {
      const x = part.positions[i]!
      const y = part.positions[i + 1]!
      const z = part.positions[i + 2]!
      const key = `${Math.round(x / WELD_M)},${Math.round(y / WELD_M)},${Math.round(z / WELD_M)}`
      let id = ids.get(key)

      if (id === undefined) {
        id = points.length
        ids.set(key, id)
        points.push([x, y, z])
      }

      welded.push(id)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
      sx += x
      sz += z
      count += 1
    }

    const triangles = part.index ? part.index.length / 3 : part.positions.length / 9

    for (let t = 0; t < triangles; t += 1) {
      for (let k = 0; k < 3; k += 1) {
        const a = welded[part.index ? part.index[t * 3 + k]! : t * 3 + k]!
        const b = welded[part.index ? part.index[t * 3 + ((k + 1) % 3)]! : t * 3 + ((k + 1) % 3)]!

        if (a !== b) {
          const key = a < b ? `${a}_${b}` : `${b}_${a}`
          edges.set(key, (edges.get(key) ?? 0) + 1)
        }
      }
    }
  }

  const axis: [number, number] = [sx / Math.max(1, count), sz / Math.max(1, count)]
  const next = new Map<number, number[]>()

  for (const [key, faces] of edges) {
    if (faces !== 1) continue
    const [a, b] = key.split('_').map(Number) as [number, number]
    ;(next.get(a) ?? next.set(a, []).get(a)!).push(b)
    ;(next.get(b) ?? next.set(b, []).get(b)!).push(a)
  }

  if (next.size === 0) {
    return { ok: false, reason: 'no-open-edges' }
  }

  // Walk each run of free edges; keep the ones that close.
  const seen = new Set<number>()
  const loops: [number, number, number][][] = []

  for (const start of next.keys()) {
    if (seen.has(start)) continue
    const loop = [start]
    seen.add(start)
    let previous = -1
    let current = start

    for (;;) {
      const step = next.get(current)!.find((id) => id !== previous && !seen.has(id))
      if (step === undefined) break
      seen.add(step)
      loop.push(step)
      previous = current
      current = step
    }

    if (loop.length >= 8 && next.get(current)!.includes(start)) {
      loops.push(loop.map((id) => points[id]!))
    }
  }

  const middle = (minY + maxY) / 2
  const described = loops.map((loop) => ({
    loop,
    y: loop.reduce((sum, p) => sum + p[1], 0) / loop.length,
    round: holdsAxis(loop, axis),
    length: perimeter(loop),
  }))
  // Arm openings: above the middle (an armhole, a short sleeve), or a long sleeve's cuff hanging beside the body. A trouser leg's hem hangs under it.
  const beside = (loop: readonly [number, number, number][]) => {
    const [cx, cz] = [loop.reduce((sum, p) => sum + p[0], 0) / loop.length, loop.reduce((sum, p) => sum + p[2], 0) / loop.length]
    return Math.hypot(cx - axis[0], cz - axis[1]) > ARM_BESIDE_M
  }
  const arms = described.some((entry) => !entry.round && entry.length > 0.15 && (entry.y > middle || beside(entry.loop)))
  const neck = described.filter((entry) => entry.round && entry.y > middle && entry.length > 0.25 && entry.length < 1.1).sort((a, b) => b.y - a.y)[0]

  if (!neck || !arms) {
    return { ok: false, reason: 'no-neck' }
  }

  return { ok: true, loop: fromFront(neck.loop, axis), length: neck.length, axis }
}

function perimeter(loop: readonly [number, number, number][]) {
  let length = 0

  for (let i = 0; i < loop.length; i += 1) {
    const a = loop[i]!
    const b = loop[(i + 1) % loop.length]!
    length += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  }

  return length
}

/** Whether the loop, seen from above, goes round the axis. */
function holdsAxis(loop: readonly [number, number, number][], [ax, az]: [number, number]) {
  let inside = false

  for (let i = 0, j = loop.length - 1; i < loop.length; j = i, i += 1) {
    const [xi, , zi] = loop[i]!
    const [xj, , zj] = loop[j]!

    if (zi > az !== zj > az && ax < ((xj - xi) * (az - zi)) / (zj - zi) + xi) {
      inside = !inside
    }
  }

  return inside
}

/** The loop turning one fixed way round the axis, starting at the front centre (+z). */
function fromFront(loop: [number, number, number][], [ax, az]: [number, number]) {
  let area = 0

  for (let i = 0; i < loop.length; i += 1) {
    const a = loop[i]!
    const b = loop[(i + 1) % loop.length]!
    area += (a[0] - ax) * (b[2] - az) - (b[0] - ax) * (a[2] - az)
  }

  // Seen from above (+y), x right and z toward the viewer: a positive sum in x→z runs clockwise.
  const ordered = area > 0 ? [...loop].reverse() : [...loop]
  let front = 0
  let best = -Infinity

  ordered.forEach(([x, , z], index) => {
    // Furthest toward the front, near the middle.
    const score = z - az - Math.abs(x - ax) * 2

    if (score > best) {
      best = score
      front = index
    }
  })

  return [...ordered.slice(front), ...ordered.slice(0, front)]
}
