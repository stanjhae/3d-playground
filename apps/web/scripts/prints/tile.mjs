// Helpers for the ready-made prints (scripts/build-prints.mjs). Each print
// is one square tile that repeats in every direction: whatever crosses an
// edge is drawn again on the far side, so the tile meets itself with no seam.

export const SIZE = 512

/**
 * Draws each item at its place, and again a tile away wherever it reaches
 * over an edge. `r` is how far the item reaches from its middle, at least.
 */
export function tiled(items, size = SIZE) {
  let out = ''
  for (const { x, y, r, draw } of items) {
    for (const dy of [-size, 0, size]) {
      for (const dx of [-size, 0, size]) {
        const cx = x + dx
        const cy = y + dy
        if (cx + r > 0 && cx - r < size && cy + r > 0 && cy - r < size) {
          out += draw(cx, cy)
        }
      }
    }
  }
  return out
}

/** The shortest way between two places on the repeating tile. */
export function apart(a, b, size = SIZE) {
  const near = (d) => Math.abs(((((d + size / 2) % size) + size) % size) - size / 2)
  return Math.hypot(near(a.x - b.x), near(a.y - b.y))
}

/**
 * Scatters circles of the given radii so none overlaps another, counting
 * the neighbours over the tile's edges. Largest first; one that finds no
 * room is left out.
 */
export function scatter(radii, random, { gap = 4, tries = 600, size = SIZE } = {}) {
  const placed = []
  radii.forEach((r, index) => {
    for (let attempt = 0; attempt < tries; attempt += 1) {
      const spot = { x: random() * size, y: random() * size, r, index }
      if (placed.every((other) => apart(spot, other, size) > r + other.r + gap)) {
        placed.push(spot)
        return
      }
    }
  })
  return placed
}
