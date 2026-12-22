import { describe, expect, test } from 'vitest'

import { BLEND_LIMITS, blendColorAt, blendDepth, blendWeights } from './base-gradient'
import { BASE_KINDS, type CanonicalBlendPoint, type CanonicalDocument, createEmptyCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { techPackSpec } from './export/tech-pack-spec'
import { basePatternCommand, baseStyleCommand, blendPointsCommand, createTeeEngine } from './editor-canonical'
import { rasterizeLayers } from './paint-atlas'
import { atlasPixelForUv, panelPointToUv } from './panel-uv'
import { renderPanel, toRenderDocument } from './render-projection'
import { previewVersion } from './version-history'

const RED = '#ff0000'
const BLUE = '#0000ff'
const GREEN = '#00ff00'

describe('the blend between colour points', () => {
  test('the weights share the colour out, all of it', () => {
    const weights = blendWeights({ distances2: [0.04, 0.09, 0.25] })
    expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 9)
    // Nearer pulls harder.
    expect(weights[0]).toBeGreaterThan(weights[1]!)
    expect(weights[1]).toBeGreaterThan(weights[2]!)
  })

  test('right on a point, that point’s colour; half way between two, half of each', () => {
    const points = [
      { position: [0, 0, 0] as const, color: RED },
      { position: [1, 0, 0] as const, color: BLUE },
    ]
    expect(blendColorAt({ points, at: [0, 0, 0] })).toBe(RED)
    expect(blendColorAt({ points, at: [1, 0, 0] })).toBe(BLUE)
    expect(blendColorAt({ points, at: [0.5, 0, 0] })).toBe('#800080')
  })

  test('a point’s colour holds round it, then blends smoothly: no step anywhere along the way', () => {
    const points = [
      { position: [0, 0, 0] as const, color: '#000000' },
      { position: [1, 0, 0] as const, color: '#ffffff' },
    ]
    const greys = Array.from({ length: 41 }, (_, step) => Number.parseInt(blendColorAt({ points, at: [step / 40, 0, 0] }).slice(1, 3), 16))
    // A quarter of the way, still mostly the first colour.
    expect(greys[10]).toBeLessThan(20)
    // Always getting lighter, never by a jump.
    for (let step = 1; step < greys.length; step += 1) {
      expect(greys[step]).toBeGreaterThanOrEqual(greys[step - 1]!)
      expect(greys[step]! - greys[step - 1]!).toBeLessThan(30)
    }
  })

  test('depth: the front stands out, the back away, and the two meet at the side seams', () => {
    expect(blendDepth({ s: 0, sign: 1, halfDepth: 0.1 })).toBeCloseTo(0.1)
    expect(blendDepth({ s: 0, sign: -1, halfDepth: 0.1 })).toBeCloseTo(-0.1)
    expect(blendDepth({ s: 1, sign: 1, halfDepth: 0.1 })).toBeCloseTo(0)
    expect(blendDepth({ s: -1, sign: -1, halfDepth: 0.1 })).toBeCloseTo(0)
    // A sleeve sits at the side.
    expect(blendDepth({ s: 0, sign: 0, halfDepth: 0.1 })).toBe(0)
  })
})

function blendDocument({ points, templateId }: { points: CanonicalBlendPoint[]; templateId?: string }) {
  const document = createEmptyCanonicalDocument(templateId ? { templateId } : {})
  document.base = { kind: 'blend', points }
  return document
}

/** The colour at a point of a render panel (the atlas's own panels and places), from the rasterised atlas. */
function rgbAt({ document, panel, x, y }: { document: CanonicalDocument; panel: string; x: number; y: number }) {
  const render = toRenderDocument({ document }).document
  const atlas = rasterizeLayers({ document: render, width: 512, height: 512 })
  const uv = panelPointToUv({ rects: render.panelUv, panel: panel as never, x, y })
  const { index } = atlasPixelForUv({ u: uv.u, v: uv.v, width: atlas.width, height: atlas.height })
  expect(atlas.pixels[index + 3]).toBe(255)
  return { r: atlas.pixels[index]!, g: atlas.pixels[index + 1]!, b: atlas.pixels[index + 2]! }
}

describe('the blend drawn into the print', () => {
  const frontAndBack = blendDocument({
    points: [
      { panel: 'front', x: 0.5, y: 0.5, color: RED },
      { panel: 'back', x: 0.5, y: 0.5, color: BLUE },
    ],
  })

  test('each point’s own colour where it sits, on the front and on the back', () => {
    const front = rgbAt({ document: frontAndBack, panel: 'front', x: 0.5, y: 0.5 })
    const back = rgbAt({ document: frontAndBack, panel: 'back', x: 0.5, y: 0.5 })
    expect(front.r).toBeGreaterThan(240)
    expect(front.b).toBeLessThan(15)
    expect(back.b).toBeGreaterThan(240)
    expect(back.r).toBeLessThan(15)
  })

  test('round the side, the front and the back meet in the same colour: the blend crosses the seam', () => {
    // The T-shirt's side seams: the front's left edge meets the back's right (the back is drawn as seen from behind).
    const frontSide = rgbAt({ document: frontAndBack, panel: 'front', x: 0.04, y: 0.35 })
    const backSide = rgbAt({ document: frontAndBack, panel: 'back', x: 0.96, y: 0.35 })
    // Both are a mix, neither colour's own...
    expect(frontSide.r).toBeGreaterThan(60)
    expect(frontSide.b).toBeGreaterThan(60)
    // ...and nearly the same mix either side of the seam.
    expect(Math.abs(frontSide.r - backSide.r)).toBeLessThan(40)
    expect(Math.abs(frontSide.b - backSide.b)).toBeLessThan(40)
  })

  test('a point on the hem and one on the chest blend up the front, the back following round', () => {
    const document = blendDocument({
      points: [
        { panel: 'front', x: 0.5, y: 0.9, color: RED },
        { panel: 'front', x: 0.5, y: 0.05, color: GREEN },
        { panel: 'right', x: 0.5, y: 0.5, color: BLUE },
      ],
    })
    expect(rgbAt({ document, panel: 'front', x: 0.5, y: 0.9 }).r).toBeGreaterThan(240)
    expect(rgbAt({ document, panel: 'front', x: 0.5, y: 0.05 }).g).toBeGreaterThan(240)
    // Half way up the front: a mix of the two, mostly not the sleeve's.
    const middle = rgbAt({ document, panel: 'front', x: 0.5, y: 0.5 })
    expect(middle.r).toBeGreaterThan(40)
    expect(middle.g).toBeGreaterThan(40)
    // The canonical right sleeve is drawn on its render panel (the T-shirt's are swapped).
    expect(rgbAt({ document, panel: renderPanel({ panel: 'right', template: document.template }), x: 0.5, y: 0.5 }).b).toBeGreaterThan(200)
  })

  test('on a garment with a hood and phased sleeves (the hoodie) every panel takes the blend', () => {
    const document = blendDocument({
      templateId: 'hoodie',
      points: [
        { panel: 'front', x: 0.5, y: 0.5, color: RED },
        { panel: 'back', x: 0.5, y: 0.5, color: BLUE },
      ],
    })
    expect(rgbAt({ document, panel: 'front', x: 0.5, y: 0.5 }).r).toBeGreaterThan(240)
    expect(rgbAt({ document, panel: 'back', x: 0.5, y: 0.5 }).b).toBeGreaterThan(240)
    // The sleeves sit between: a mix.
    const sleeve = rgbAt({ document, panel: 'left', x: 0.5, y: 0.5 })
    expect(sleeve.r).toBeGreaterThan(30)
    expect(sleeve.b).toBeGreaterThan(30)
  })

  test('the projection carries the points on their render panels, the back’s mirrored', () => {
    const document = blendDocument({
      points: [
        { panel: 'front', x: 0.2, y: 0.5, color: RED },
        { panel: 'back', x: 0.2, y: 0.5, color: BLUE },
      ],
    })
    const layers = toRenderDocument({ document }).document.layers.filter((layer) => layer.kind === 'pattern' && layer.id.startsWith('base-fill-'))
    expect(layers.length).toBe(4)
    const gradient = layers[0]!.kind === 'pattern' ? layers[0]!.gradient : undefined
    expect(gradient?.points?.map((point) => [point.panel, point.x])).toEqual([
      ['front', 0.2],
      ['back', 0.8],
    ])
    // What a build without points draws instead: the first two colours, top to bottom.
    expect(gradient?.colors).toEqual([RED, BLUE])
  })
})

describe('the saved blend', () => {
  const points: CanonicalBlendPoint[] = [
    { panel: 'front', x: 0.5, y: 0.78, color: RED },
    { panel: 'back', x: 0.25, y: 0.2, color: BLUE },
    { panel: 'left', x: 0.5, y: 0.5, color: GREEN },
  ]

  test('a blend design is valid and comes back the same through JSON, with its cloth', () => {
    const document = blendDocument({ points })
    document.base = { ...document.base, fabric: 'jersey' } as CanonicalDocument['base']
    const stored = JSON.parse(JSON.stringify(document)) as unknown
    expect(validateCanonicalDocument({ value: stored }).ok).toBe(true)
    expect(stored).toEqual(document)
  })

  test.each([
    ['one point', { points: points.slice(0, 1) }],
    ['seven points', { points: [...points, ...points, points[0]] }],
    ['a point on a panel the garment has not', { points: [points[0], { ...points[1], panel: 'hood-left' }] }],
    ['a point off the panel', { points: [points[0], { ...points[1], x: 1.2 }] }],
    ['a colour not #rrggbb', { points: [points[0], { ...points[1], color: 'red' }] }],
    ['a point with an unknown field', { points: [points[0], { ...points[1], size: 2 }] }],
    ['a pair of colours, which a blend has none of', { colors: [RED, BLUE] }],
  ])('refused: %s', (_, change) => {
    const document = { ...blendDocument({ points }), base: { ...blendDocument({ points }).base, ...change } }
    expect(validateCanonicalDocument({ value: document }).ok).toBe(false)
  })

  test('an older build fails safe: its kind list ends before blend, and an unknown kind is refused', () => {
    // Append-only: every earlier kind keeps its place, blend comes last.
    expect(BASE_KINDS.slice(0, 5)).toEqual(['solid', 'stripes', 'check', 'motif', 'gradient'])
    expect(BASE_KINDS.at(-1)).toBe('blend')
    const older = BASE_KINDS.slice(0, 5)
    expect(older.includes(blendDocument({ points }).base.kind as never)).toBe(false)
  })

  test('designs saved before blends still load: a gradient and a check', () => {
    for (const base of [
      { kind: 'gradient', colors: ['#000000', '#ffffff'], direction: 'down', midpoint: 0.5 },
      { kind: 'check', colors: ['#f3efe6', '#1a1c22'], period: 0.08, angle: 0.5 },
    ]) {
      const older = { ...createEmptyCanonicalDocument({ templateId: 'tee-crew-short', version: 7 }), base }
      expect(validateCanonicalDocument({ value: JSON.parse(JSON.stringify(older)) }).ok).toBe(true)
    }
  })

  test('version history and the tech pack name it', () => {
    const document = blendDocument({ points })
    expect(previewVersion({ document }).base.label).toBe('Colour blend, 3 points')
    expect(previewVersion({ document }).base.colors).toEqual([RED, BLUE, GREEN])
    expect(JSON.stringify(techPackSpec({ document, garmentLabel: 'T-shirt' }))).toContain('3 colour points')
  })
})

describe('blend commands', () => {
  test('picking Colour blend starts two points on the front, the cloth colour high', () => {
    const engine = createTeeEngine({})
    const command = basePatternCommand({ engine, patternId: 'blend', fillColor: '#1a1c22' })
    expect(command?.type).toBe('setBase')
    const base = command?.type === 'setBase' ? command.base : null
    expect(base?.kind).toBe('blend')
    const blend = base?.kind === 'blend' ? base : null
    expect(blend?.points.length).toBe(2)
    expect(blend?.points[0]!.y).toBeGreaterThan(blend!.points[1]!.y)
    expect(blend?.points[1]!.color).toBe('#1a1c22')
  })

  test('points are added, moved, recoloured and removed one change at a time, held to 2–6 and to the panels', () => {
    const document = blendDocument({ points: [{ panel: 'front', x: 0.5, y: 0.5, color: RED }, { panel: 'back', x: 0.5, y: 0.5, color: BLUE }] })
    const base = document.base as Extract<CanonicalDocument['base'], { kind: 'blend' }>
    const added = blendPointsCommand({ document, points: [...base.points, { panel: 'left', x: 0.4, y: 0.6, color: GREEN }] })
    expect(added?.type === 'setBase' && added.base.kind === 'blend' ? added.base.points.length : 0).toBe(3)
    // Places are kept to thousandths and inside the panel.
    const moved = blendPointsCommand({ document, points: [{ ...base.points[0]!, x: 1.4, y: 0.123456 }, base.points[1]!] })
    expect(moved?.type === 'setBase' && moved.base.kind === 'blend' ? moved.base.points[0] : null).toMatchObject({ x: 1, y: 0.123 })
    // Nothing changed, too few, too many or off the garment: no command.
    expect(blendPointsCommand({ document, points: base.points })).toBeNull()
    expect(blendPointsCommand({ document, points: base.points.slice(0, 1) })).toBeNull()
    expect(blendPointsCommand({ document, points: Array.from({ length: BLEND_LIMITS.maxPoints + 1 }, () => base.points[0]!) })).toBeNull()
    expect(blendPointsCommand({ document, points: [base.points[0]!, { ...base.points[1]!, panel: 'hood' }] })).toBeNull()
  })

  test('the cloth colour (Colour & fabric) is the first point’s colour', () => {
    const document = blendDocument({ points: [{ panel: 'front', x: 0.5, y: 0.5, color: RED }, { panel: 'back', x: 0.5, y: 0.5, color: BLUE }] })
    const command = baseStyleCommand({ base: document.base, colors: [GREEN, BLUE] })
    expect(command?.type === 'setBase' && command.base.kind === 'blend' ? command.base.points.map((point) => point.color) : null).toEqual([GREEN, BLUE])
    expect(toRenderDocument({ document }).document.overrides[0]?.color).toBe(RED)
  })
})
