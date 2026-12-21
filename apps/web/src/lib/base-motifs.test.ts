import { describe, expect, test } from 'vitest'

import { COLOUR_PATTERN_GROUPS, COLOUR_PATTERN_LABELS, MOTIF_IDS, MOTIF_LABELS, MOTIF_REPEATS, THUMBNAIL_BANDS, colourPatternInk, motifInk, repeatFactor } from './base-motifs'
import { createEmptyCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { toRenderDocument } from './render-projection'
import { previewVersion } from './version-history'

// Tester, 22 Nov: more patterns, such as scales, honeycomb and leopard.

/** Share of one repeat a motif inks, sampled on a grid. */
function coverage({ motif }: { motif: (typeof MOTIF_IDS)[number] }) {
  let inked = 0
  // A step that divides no pattern's repeat, so fine dots aren't missed or counted twice.
  const steps = 97

  for (let y = 0; y < steps; y += 1) {
    for (let x = 0; x < steps; x += 1) {
      inked += motifInk({ motif, x: (x / steps) * 8, y: (y / steps) * 8 }) ? 1 : 0
    }
  }

  return inked / (steps * steps)
}

describe('base motifs', () => {
  test.each(MOTIF_IDS)('%s shows both colours, and draws the same every time', (motif) => {
    const share = coverage({ motif })
    expect(share).toBeGreaterThan(0.08)
    expect(share).toBeLessThan(0.92)
    expect(coverage({ motif })).toBe(share)
  })

  test('the motifs differ from one another', () => {
    const signature = (motif: (typeof MOTIF_IDS)[number]) =>
      Array.from({ length: 32 * 32 }, (_, index) => (motifInk({ motif, x: ((index % 32) / 32) * 4, y: (Math.floor(index / 32) / 32) * 4 }) ? '1' : '0')).join('')
    expect(new Set(MOTIF_IDS.map(signature)).size).toBe(MOTIF_IDS.length)
  })

  test('a motif base is saved with its name, two colours and a period', () => {
    const document = createEmptyCanonicalDocument()
    document.base = { kind: 'motif', motif: 'honeycomb', colors: ['#f3efe6', '#1a1c22'], period: 0.08 }
    expect(validateCanonicalDocument({ value: document }).ok).toBe(true)

    const unknown = { ...document, base: { ...document.base, motif: 'no-such-motif' } }
    expect(validateCanonicalDocument({ value: unknown }).ok).toBe(false)

    const third = { ...document, base: { ...document.base, colors: ['#f3efe6', '#1a1c22', '#c4a15a'] } }
    expect(validateCanonicalDocument({ value: third }).ok).toBe(false)
  })

  test('it draws on every side as that motif, and history names it', () => {
    const document = createEmptyCanonicalDocument()
    document.base = { kind: 'motif', motif: 'leopard', colors: ['#e6d3a8', '#2a1d14'], period: 0.1 }
    const { document: render } = toRenderDocument({ document })
    const fills = render.layers.filter((layer) => layer.id.startsWith('base-fill'))

    expect(fills.length).toBeGreaterThan(0)
    expect(fills.every((layer) => layer.kind === 'pattern' && layer.patternId === 'leopard')).toBe(true)
    expect(previewVersion({ document }).base.label).toBe('Leopard')
  })
})

// Client, 19 Dec: "could we add more predefined patterns?"; each must tile without a seam.
describe('the pattern catalogue', () => {
  test('the first six keep their places and names, as saved designs use them', () => {
    expect(MOTIF_IDS.slice(0, 6)).toEqual(['dots', 'chevron', 'houndstooth', 'honeycomb', 'scales', 'leopard'])
    expect(MOTIF_IDS.length).toBeGreaterThanOrEqual(6 + 12)
  })

  test.each(MOTIF_IDS.filter((motif) => MOTIF_REPEATS[motif]))('%s lands on itself one repeat across and one down', (motif) => {
    const repeat = MOTIF_REPEATS[motif]!
    let off = 0
    let total = 0

    // Off the round numbers, where an edge could fall either way by a rounding error.
    for (let y = -3.0137; y < 9; y += 0.1731) {
      for (let x = -3.0079; x < 9; x += 0.1931) {
        const here = motifInk({ motif, x, y })
        off += motifInk({ motif, x: x + repeat.x, y }) === here ? 0 : 1
        off += motifInk({ motif, x, y: y + repeat.y }) === here ? 0 : 1
        total += 2
      }
    }

    expect(off / total).toBeLessThan(0.001)
  })

  test.each(MOTIF_IDS.filter((motif) => MOTIF_REPEATS[motif]))('%s: a drawn tile’s far edge meets its near edge', (motif) => {
    const repeat = MOTIF_REPEATS[motif]!
    const size = 240
    const at = (column: number, row: number) => motifInk({ motif, x: ((column + 0.5) / size) * repeat.x, y: ((row + 0.5) / size) * repeat.y })
    // Changes of colour between two neighbouring lines of pixels; across the edge there are no more than somewhere inside.
    const across = (from: number, to: number) => Array.from({ length: size }, (_, row) => at(from, row) !== at(to, row)).filter(Boolean).length
    const down = (from: number, to: number) => Array.from({ length: size }, (_, column) => at(column, from) !== at(column, to)).filter(Boolean).length
    const inside = (count: typeof across) => Math.max(...Array.from({ length: size - 1 }, (_, line) => count(line, line + 1)))

    expect(across(size - 1, 0)).toBeLessThanOrEqual(inside(across) + 2)
    expect(down(size - 1, 0)).toBeLessThanOrEqual(inside(down) + 2)
  })

  test('only Leopard never repeats: it scatters over the whole garment, so it has no tile to show a seam', () => {
    expect(MOTIF_IDS.filter((motif) => MOTIF_REPEATS[motif] === null)).toEqual(['leopard'])
  })

  test('every pattern is offered once, with its own name, a thumbnail that shows both colours, and a scale', () => {
    const offered = COLOUR_PATTERN_GROUPS.flatMap((group) => group.patterns)
    expect([...offered].sort()).toEqual(['check', 'stripe', ...MOTIF_IDS].sort())
    expect(new Set(offered.map((pattern) => COLOUR_PATTERN_LABELS[pattern])).size).toBe(offered.length)

    for (const pattern of offered) {
      expect(COLOUR_PATTERN_LABELS[pattern], pattern).toMatch(/^[A-Z][a-z]+( [a-z]+)*$/)
      expect(repeatFactor({ pattern }), pattern).toBeGreaterThan(0)
      const bands = THUMBNAIL_BANDS[pattern]
      const drawn = Array.from({ length: 64 * 64 }, (_, index) =>
        colourPatternInk({ pattern, x: (((index % 64) + 0.5) / 64) * bands, y: ((Math.floor(index / 64) + 0.5) / 64) * bands }),
      ).filter(Boolean).length
      expect(drawn / (64 * 64), pattern).toBeGreaterThan(0.08)
      expect(drawn / (64 * 64), pattern).toBeLessThan(0.92)
    }
  })

  test('every new motif is a base a design can be saved with', () => {
    for (const motif of MOTIF_IDS) {
      const document = createEmptyCanonicalDocument()
      document.base = { kind: 'motif', motif, colors: ['#f3efe6', '#1a1c22'], period: 0.08 }
      expect(validateCanonicalDocument({ value: document }).ok, motif).toBe(true)
      expect(previewVersion({ document }).base.label).toBe(MOTIF_LABELS[motif])
    }
  })
})
