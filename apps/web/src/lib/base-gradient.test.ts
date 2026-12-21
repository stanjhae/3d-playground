import { describe, expect, test } from 'vitest'

import {
  GRADIENT_DIRECTIONS,
  GRADIENT_ENDS,
  type GradientDirection,
  gradientAlong,
  gradientColor,
  gradientPlace,
  gradientShare,
  printSpaceGradientBox,
} from './base-gradient'
import { BASE_KINDS, type CanonicalDocument, createEmptyCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { basePatternCommand, baseStyleCommand } from './editor-canonical'
import { rasterizeLayers } from './paint-atlas'
import { panelPointToUv, atlasPixelForUv } from './panel-uv'
import { PRINT_SPACES } from './print-space.gen'
import { toRenderDocument } from './render-projection'
import { previewVersion } from './version-history'
import { techPackSpec } from './export/tech-pack-spec'

const BLACK = '#000000'
const WHITE = '#ffffff'
const gradient = (direction: GradientDirection, midpoint = 0.5) => ({ colors: [BLACK, WHITE] as const, direction, midpoint })
/** The second colour's share at a point, from the grey drawn there. */
const shareAt = ({ direction, midpoint = 0.5, across, down }: { direction: GradientDirection; midpoint?: number; across: number; down: number }) =>
  Number.parseInt(gradientColor({ gradient: gradient(direction, midpoint), across, down }).slice(1, 3), 16) / 255

describe('the gradient colour at a point of the garment', () => {
  // Corners and middle of the garment: across 0 is its left as you face the front, down 0 its highest point.
  const TOP_LEFT = { across: 0, down: 0 }
  const TOP_RIGHT = { across: 1, down: 0 }
  const BOTTOM_LEFT = { across: 0, down: 1 }
  const BOTTOM_RIGHT = { across: 1, down: 1 }
  const MIDDLE = { across: 0.5, down: 0.5 }

  test.each([
    // direction, where the first colour is whole, where the second is whole
    ['down', [TOP_LEFT, TOP_RIGHT], [BOTTOM_LEFT, BOTTOM_RIGHT]],
    ['up', [BOTTOM_LEFT, BOTTOM_RIGHT], [TOP_LEFT, TOP_RIGHT]],
    ['right', [TOP_LEFT, BOTTOM_LEFT], [TOP_RIGHT, BOTTOM_RIGHT]],
    ['left', [TOP_RIGHT, BOTTOM_RIGHT], [TOP_LEFT, BOTTOM_LEFT]],
    ['down-right', [TOP_LEFT], [BOTTOM_RIGHT]],
    ['down-left', [TOP_RIGHT], [BOTTOM_LEFT]],
  ] as const)('%s: the first colour at its start, the second at its end, half and half in the middle', (direction, first, second) => {
    for (const point of first) {
      expect(gradientColor({ gradient: gradient(direction), ...point })).toBe(BLACK)
    }
    for (const point of second) {
      expect(gradientColor({ gradient: gradient(direction), ...point })).toBe(WHITE)
    }
    expect(shareAt({ direction, ...MIDDLE })).toBeCloseTo(0.5, 1)
  })

  test('the diagonals are half and half on the other diagonal', () => {
    expect(shareAt({ direction: 'down-right', ...TOP_RIGHT })).toBeCloseTo(0.5, 1)
    expect(shareAt({ direction: 'down-right', ...BOTTOM_LEFT })).toBeCloseTo(0.5, 1)
    expect(shareAt({ direction: 'down-left', ...TOP_LEFT })).toBeCloseTo(0.5, 1)
    expect(shareAt({ direction: 'down-left', ...BOTTOM_RIGHT })).toBeCloseTo(0.5, 1)
  })

  test('top to bottom changes only with height, left to right only across', () => {
    for (const across of [0, 0.3, 1]) {
      expect(shareAt({ direction: 'down', across, down: 0.25 })).toBeCloseTo(0.25, 1)
    }
    for (const down of [0, 0.6, 1]) {
      expect(shareAt({ direction: 'right', across: 0.75, down })).toBeCloseTo(0.75, 1)
    }
  })

  test.each([0.1, 0.25, 0.5, 0.7, 0.9])('midpoint %s: half and half exactly there, and the blend never turns back', (midpoint) => {
    expect(gradientShare({ along: midpoint, midpoint })).toBeCloseTo(0.5, 6)
    expect(gradientShare({ along: 0, midpoint })).toBe(0)
    expect(gradientShare({ along: 1, midpoint })).toBe(1)

    let last = -1
    for (let along = 0; along <= 1.0001; along += 0.01) {
      const share = gradientShare({ along, midpoint })
      expect(share).toBeGreaterThanOrEqual(last)
      last = share
    }

    // On the garment: 'down' is half grey at that height, 'up' at that height from the hem.
    expect(shareAt({ direction: 'down', midpoint, across: 0.5, down: midpoint })).toBeCloseTo(0.5, 1)
    expect(shareAt({ direction: 'up', midpoint, across: 0.5, down: 1 - midpoint })).toBeCloseTo(0.5, 1)
  })

  test('a lower midpoint brings the second colour higher', () => {
    expect(shareAt({ direction: 'down', midpoint: 0.2, across: 0.5, down: 0.4 })).toBeGreaterThan(shareAt({ direction: 'down', midpoint: 0.8, across: 0.5, down: 0.4 }))
  })

  test('past either end, the end colour', () => {
    expect(gradientAlong({ direction: 'down', across: 0.5, down: -0.2 })).toBe(0)
    expect(gradientAlong({ direction: 'down', across: 0.5, down: 1.4 })).toBe(1)
  })

  test('each colour is named for where it sits', () => {
    expect(GRADIENT_ENDS.down).toEqual(['Top', 'Bottom'])
    expect(GRADIENT_ENDS.up).toEqual(['Bottom', 'Top'])
    expect(GRADIENT_ENDS.right).toEqual(['Left', 'Right'])
    expect(GRADIENT_ENDS.left).toEqual(['Right', 'Left'])
    expect(Object.keys(GRADIENT_ENDS)).toEqual([...GRADIENT_DIRECTIONS])
  })
})

describe('one blend over the whole garment', () => {
  test('a sleeve phased from the body (the coat @2) keeps the heights the model measured for it', () => {
    const table = PRINT_SPACES['/models/coat-v2.glb']!
    const box = printSpaceGradientBox({ table })
    const sleeve = table.panels.left!
    const capY = Math.max(...sleeve.pieces.map(([, vMax, offset]) => vMax * table.metresPerUv + offset))
    const place = gradientPlace({ table, panel: 'left', box, x: 0.1, y: capY })
    // Its cap reads the body's height at the shoulder (`sleeveFromBody`), so it is moved nowhere.
    expect(place.down).toBeCloseTo((box.y1 - capY) / (box.y1 - box.y0), 9)
    expect(place.across).toBeCloseTo((0.1 - box.x0) / (box.x1 - box.x0), 9)
    // Below the collar, above the hem.
    expect(place.down).toBeGreaterThan(0.1)
    expect(place.down).toBeLessThan(0.7)
  })

  test('the T-shirt’s sleeves, measured from their own middle, hang from the body’s top', () => {
    const table = PRINT_SPACES['/models/tee-real-v7.glb']!
    const box = printSpaceGradientBox({ table })
    // The box is the body's: hem to shoulder, side seam to side seam.
    expect(box.y0).toBeCloseTo(0, 2)
    expect(box.y1).toBeGreaterThan(0.6)
    expect(box.x1 - box.x0).toBeGreaterThan(0.4)

    const sleeve = table.panels.right!
    const capY = Math.max(...sleeve.pieces.map(([, vMax, offset]) => vMax * table.metresPerUv + offset))
    const hemY = Math.min(...sleeve.pieces.map(([vMin, , offset]) => vMin * table.metresPerUv + offset))
    expect(gradientPlace({ table, panel: 'right', box, x: 0, y: capY }).down).toBeCloseTo(0, 6)
    const hem = gradientPlace({ table, panel: 'right', box, x: 0, y: hemY }).down
    expect(hem).toBeGreaterThan(0.2)
    expect(hem).toBeLessThan(0.6)
    // Across, each sleeve takes its own side's colour.
    expect(gradientPlace({ table, panel: 'right', box, x: 0, y: capY }).across).toBe(1)
    expect(gradientPlace({ table, panel: 'left', box, x: 0, y: capY }).across).toBe(0)
    // The body keeps its own place.
    expect(gradientPlace({ table, panel: 'front', box, x: 0, y: box.y0 }).down).toBeCloseTo(1, 6)
  })
})

function gradientDocument({ direction = 'down', midpoint = 0.5, templateId }: { direction?: GradientDirection; midpoint?: number; templateId?: string } = {}) {
  const document = createEmptyCanonicalDocument(templateId ? { templateId } : {})
  document.base = { kind: 'gradient', colors: [BLACK, WHITE], direction, midpoint }
  return document
}

/** The grey at a point of a panel, 0–1, from the rasterised atlas. */
function greyAt({ document, panel, x, y }: { document: CanonicalDocument; panel: string; x: number; y: number }) {
  const render = toRenderDocument({ document }).document
  const atlas = rasterizeLayers({ document: render, width: 512, height: 512 })
  const uv = panelPointToUv({ rects: render.panelUv, panel: panel as never, x, y })
  const { index } = atlasPixelForUv({ u: uv.u, v: uv.v, width: atlas.width, height: atlas.height })
  expect(atlas.pixels[index + 3]).toBe(255)
  return atlas.pixels[index]! / 255
}

describe('the gradient drawn into the print', () => {
  test('top to bottom on the T-shirt: dark at the shoulders, light at the hem, front and back alike', () => {
    const document = gradientDocument()
    const frontTop = greyAt({ document, panel: 'front', x: 0.5, y: 0.97 })
    const frontHem = greyAt({ document, panel: 'front', x: 0.5, y: 0.03 })
    expect(frontTop).toBeLessThan(0.2)
    expect(frontHem).toBeGreaterThan(0.8)
    // The same height on the back reads the same grey: one blend, not one per piece.
    expect(Math.abs(greyAt({ document, panel: 'back', x: 0.5, y: 0.5 }) - greyAt({ document, panel: 'front', x: 0.5, y: 0.5 }))).toBeLessThan(0.08)
  })

  test('bottom to top is the other way up', () => {
    const document = gradientDocument({ direction: 'up' })
    expect(greyAt({ document, panel: 'front', x: 0.5, y: 0.97 })).toBeGreaterThan(0.8)
    expect(greyAt({ document, panel: 'front', x: 0.5, y: 0.03 })).toBeLessThan(0.2)
  })

  test('left to right differs across the front and not up it', () => {
    const document = gradientDocument({ direction: 'right' })
    const left = greyAt({ document, panel: 'front', x: 0.1, y: 0.4 })
    const right = greyAt({ document, panel: 'front', x: 0.9, y: 0.4 })
    expect(Math.abs(left - right)).toBeGreaterThan(0.5)
    expect(Math.abs(greyAt({ document, panel: 'front', x: 0.1, y: 0.7 }) - left)).toBeLessThan(0.08)
  })

  test('the T-shirt’s sleeves are dark like the shoulders they hang from', () => {
    const document = gradientDocument()
    for (const panel of ['left', 'right']) {
      expect(greyAt({ document, panel, x: 0.5, y: 0.95 })).toBeLessThan(0.3)
    }
  })

  test('the midpoint moves where the grey is half', () => {
    const high = greyAt({ document: gradientDocument({ midpoint: 0.2 }), panel: 'front', x: 0.5, y: 0.6 })
    const low = greyAt({ document: gradientDocument({ midpoint: 0.8 }), panel: 'front', x: 0.5, y: 0.6 })
    expect(high).toBeGreaterThan(low + 0.2)
  })
})

describe('the saved gradient', () => {
  test('a gradient design is valid and comes back the same through JSON', () => {
    const document = gradientDocument({ direction: 'down-left', midpoint: 0.35 })
    document.base = { ...document.base, fabric: 'jersey' } as CanonicalDocument['base']
    const stored = JSON.parse(JSON.stringify(document)) as unknown
    const result = validateCanonicalDocument({ value: stored })
    expect(result.ok).toBe(true)
    expect(stored).toEqual(document)
  })

  test.each([
    ['an unknown direction', { direction: 'sideways' }],
    ['a midpoint past the end', { midpoint: 0.99 }],
    ['a midpoint that is not a number', { midpoint: '0.5' }],
    ['a size, which a gradient has none of', { period: 0.08 }],
    ['three colours', { colors: [BLACK, WHITE, '#ff0000'] }],
  ])('refused: %s', (_, change) => {
    const document = { ...gradientDocument(), base: { ...gradientDocument().base, ...change } }
    expect(validateCanonicalDocument({ value: document }).ok).toBe(false)
  })

  test('refused without a direction or a midpoint', () => {
    const { direction: _direction, ...noDirection } = gradientDocument().base as Extract<CanonicalDocument['base'], { kind: 'gradient' }>
    const { midpoint: _midpoint, ...noMidpoint } = gradientDocument().base as Extract<CanonicalDocument['base'], { kind: 'gradient' }>
    expect(validateCanonicalDocument({ value: { ...gradientDocument(), base: noDirection } }).ok).toBe(false)
    expect(validateCanonicalDocument({ value: { ...gradientDocument(), base: noMidpoint } }).ok).toBe(false)
  })

  test('an older build fails safe: the base kind list it checks against has no gradient, and an unknown kind is refused', () => {
    // An older build's list is this one without 'gradient' (append-only: earlier kinds keep their places).
    expect(BASE_KINDS.slice(0, 4)).toEqual(['solid', 'stripes', 'check', 'motif'])
    const unknown = { ...gradientDocument(), base: { ...gradientDocument().base, kind: 'not-a-kind-yet' } }
    const result = validateCanonicalDocument({ value: unknown })
    expect(result.ok).toBe(false)
    expect(result.ok ? [] : result.issues.map((issue) => issue.path)).toContain('$.base.kind')
  })

  test('a design saved before gradients loads unchanged', () => {
    // As stored before 21 Dec: a check with a turn, on a pinned tee.
    const older = {
      ...createEmptyCanonicalDocument({ templateId: 'tee-crew-short', version: 7 }),
      base: { kind: 'check', colors: ['#f3efe6', '#1a1c22'], period: 0.08, angle: 0.5 },
    }
    const stored = JSON.parse(JSON.stringify(older)) as unknown
    const result = validateCanonicalDocument({ value: stored })
    expect(result.ok).toBe(true)
    expect(stored).toEqual(older)
    // It draws as a check, with no gradient anywhere.
    const layers = toRenderDocument({ document: older as CanonicalDocument }).document.layers
    expect(layers.some((layer) => layer.kind === 'pattern' && layer.gradient)).toBe(false)
    expect(layers.some((layer) => layer.kind === 'pattern' && layer.patternId === 'check')).toBe(true)
  })

  test('version history and the tech pack name it', () => {
    const document = gradientDocument({ direction: 'up', midpoint: 0.3 })
    expect(previewVersion({ document }).base.label).toBe('Gradient, bottom to top')
    const rows = techPackSpec({ document, garmentLabel: 'T-shirt' })
    expect(JSON.stringify(rows)).toContain('bottom #000000 blending to top #ffffff')
  })
})

describe('gradient commands', () => {
  test('picking Gradient starts from the cloth colour at the top, half way', () => {
    const document = createEmptyCanonicalDocument()
    const ground = document.base.kind === 'solid' ? document.base.color : ''
    const command = basePatternCommand({ engine: { stack: { document } } as never, patternId: 'gradient', fillColor: '#123456' })
    expect(command).toEqual({ type: 'setBase', base: { kind: 'gradient', colors: [ground, '#123456'], direction: 'down', midpoint: 0.5 } })
  })

  test('a direction, a midpoint or a colour is one change, the rest kept; the midpoint held to its limits', () => {
    const base = gradientDocument().base
    expect(baseStyleCommand({ base, direction: 'left' })).toEqual({ type: 'setBase', base: { ...base, direction: 'left' } })
    expect(baseStyleCommand({ base, midpoint: 0.95 })).toEqual({ type: 'setBase', base: { ...base, midpoint: 0.9 } })
    expect(baseStyleCommand({ base, colors: [WHITE, BLACK] })).toEqual({ type: 'setBase', base: { ...base, colors: [WHITE, BLACK] } })
    expect(baseStyleCommand({ base, midpoint: 0.5 })).toBeNull()
  })
})
