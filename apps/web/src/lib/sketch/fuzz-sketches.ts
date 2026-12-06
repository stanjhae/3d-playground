import type { SketchPoint } from './path.ts'
import type { Sketch } from './sketch.ts'

/**
 * Random but plausible garment sketches, for the interpreter's fuzz tests:
 * tops with and without sleeves, dresses and skirts, drawn roughly where a
 * person would draw them on the figure, a little wobbly, sometimes with
 * mirroring off and the two sides a little different. Seeded, so a
 * failure can be replayed.
 */

/** A small seeded random number generator: 0 ≤ value < 1. */
export function mulberry32(seed: number) {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Random = () => number

const between = (random: Random, low: number, high: number) => low + (high - low) * random()

const ARM: [number, number] = [Math.sin(0.34), -Math.cos(0.34)]
/** Across the arm, toward the body. */
const INWARD: [number, number] = [-Math.cos(0.34), -Math.sin(0.34)]

function upperHalf(random: Random): SketchPoint[] {
  const neckHalf = between(random, 55, 115)
  const neckTop = between(random, 1465, 1490)
  const neckDip = between(random, 15, 170)
  const shoulder = { x: between(random, 130, 250), y: between(random, 1405, 1450) }
  const underarm = { x: between(random, 165, 270), y: between(random, 1130, 1255) }
  const dress = random() < 0.35
  const hemY = dress ? between(random, 180, 660) : between(random, 760, 1000)
  const waistX = Math.max(150, underarm.x + between(random, -35, 30))
  const hemX = dress ? between(random, waistX + 20, waistX + 300) : between(random, Math.max(waistX - 10, 180), waistX + 80)
  const points: SketchPoint[] = [{ x: 0, y: neckTop - neckDip, smooth: true }]

  if (random() < 0.6) {
    points.push({ x: neckHalf * 0.6, y: neckTop - neckDip * 0.6, smooth: true })
  }

  points.push({ x: neckHalf, y: neckTop }, shoulder)

  if (random() < 0.55) {
    const length = between(random, 90, 560)
    const outer = { x: shoulder.x + ARM[0] * length + between(random, 0, 40), y: shoulder.y + ARM[1] * length }
    // The cuff ends outside the body's side, as an arm hangs.
    const room = (outer.x - Math.max(underarm.x, waistX) - 25) / -INWARD[0]
    const across = Math.max(40, Math.min(between(random, 85, 210), room))
    const inner = { x: outer.x + INWARD[0] * across, y: outer.y + INWARD[1] * across }
    points.push(outer, inner)
    // The underarm sits above the cuff's inner corner, on the body side.
    points.push({ x: Math.min(underarm.x, inner.x - 10), y: Math.max(underarm.y, inner.y + 45) })
  } else {
    points.push({ x: shoulder.x - between(random, 5, 35), y: (shoulder.y + underarm.y) / 2, smooth: true }, underarm)
  }

  if (underarm.y > 1060 && hemY < 940) {
    points.push({ x: waistX, y: 1010, smooth: true })
  }

  if (dress && hemY < 760) {
    points.push({ x: (waistX + hemX) / 2 + between(random, -10, 25), y: 860, smooth: true })
  }

  points.push({ x: hemX, y: hemY })

  if (random() < 0.4) {
    points.push({ x: hemX * 0.5, y: hemY + between(random, -25, 25), smooth: true })
  }

  points.push({ x: 0, y: hemY + between(random, -20, 30) })
  return points
}

function skirtHalf(random: Random): SketchPoint[] {
  const waistY = between(random, 960, 1100)
  const waistX = between(random, 150, 205)
  const hipX = between(random, 190, 235)
  const hemY = between(random, 250, 800)
  const hemX = between(random, hipX - 10, hipX + 320)
  const points: SketchPoint[] = [
    { x: 0, y: waistY },
    { x: waistX, y: waistY + between(random, -10, 10) },
  ]

  if (hemY < 840) {
    points.push({ x: hipX, y: 880, smooth: true })
  }

  points.push({ x: hemX, y: hemY })

  if (random() < 0.4) {
    points.push({ x: hemX * 0.5, y: hemY + between(random, -20, 20), smooth: true })
  }

  points.push({ x: 0, y: hemY + between(random, -15, 20) })
  return points
}

function wobble(random: Random, points: SketchPoint[], mm: number): SketchPoint[] {
  return points.map((point, index) => {
    const centre = index === 0 || index === points.length - 1
    return {
      ...point,
      x: Math.round(centre ? 0 : point.x + between(random, -mm, mm)),
      y: Math.round(point.y + between(random, -mm, mm)),
    }
  })
}

export function fuzzSketch(random: Random): Sketch {
  const half = random() < 0.2 ? skirtHalf(random) : upperHalf(random)
  const right = wobble(random, half, 6)

  if (random() < 0.75) {
    return { v: 1, mirror: true, points: right }
  }

  // Mirroring off: the left side is the right, drawn again a little differently.
  const left = wobble(random, half, 10)
  const outline = [...right.slice(0, -1), ...left.slice(1).reverse().map((point) => ({ ...point, x: -point.x }))]
  return { v: 1, mirror: false, points: outline }
}

/** Points anywhere on the canvas: not a garment, and must never crash the interpreter. */
export function garbageSketch(random: Random): Sketch {
  const count = 1 + Math.floor(random() * 24)
  const mirror = random() < 0.5
  const points = Array.from({ length: count }, () => ({
    x: Math.round(between(random, mirror ? 0 : -700, 700)),
    y: Math.round(between(random, 0, 1900)),
    ...(random() < 0.5 ? { smooth: true } : {}),
  }))
  return { v: 1, mirror, points }
}
