import type { PatchShape } from './garment-trims.ts'

type Point2 = [number, number]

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

