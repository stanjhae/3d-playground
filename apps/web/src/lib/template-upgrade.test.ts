import { describe, expect, it } from 'vitest'

import { createEmptyCanonicalDocument } from './canonical-document'
import { currentTemplateFor, resolveTemplate } from './template-manifest'
import { canUpgradeTemplate, upgradeCopy, upgradeKeepsSize, upgradeToCurrentTemplate } from './template-upgrade'

function teeOn({ version }: { version: number }) {
  const document = createEmptyCanonicalDocument({ version })
  document.panels.front!.layers.push({
    id: 'word-front',
    kind: 'text',
    content: 'FRONT',
    face: 'display',
    color: '#111111',
    visible: true,
    opacity: 1,
    x: 0.3,
    y: 0.6,
    scale: 0.2,
    rotation: 0.4,
  })
  document.panels.back!.layers.push(
    {
      id: 'word-back',
      kind: 'text',
      content: 'BACK',
      face: 'sans',
      color: '#111111',
      visible: true,
      opacity: 1,
      x: 0.2,
      y: 0.5,
      scale: 0.2,
      rotation: 0.3,
    },
    {
      id: 'ink-back',
      kind: 'paint',
      visible: true,
      opacity: 1,
      strokes: [{ id: 's1', tool: 'brush', color: '#111111', width: 4, opacity: 1, points: [0.1, 0.2, 0.25, 0.4] }],
    },
  )
  return document
}

describe('upgradeToCurrentTemplate', () => {
  it('offers an overall @1 design the wrapped @2, keeping each mark\'s size and place on the cloth (client, overall dress photo)', () => {
    const source = createEmptyCanonicalDocument({ templateId: 'overall' })
    source.template = { id: 'overall', version: 1 }
    source.panels.front!.layers.push({ id: 'word', kind: 'text', content: 'BIB', face: 'sans', color: '#111111', visible: true, opacity: 1, x: 0.5, y: 0.7, scale: 0.2, rotation: 0 })

    expect(canUpgradeTemplate({ document: source })).toBe(true)
    expect(upgradeKeepsSize({ document: source })).toBe(true)
    const result = upgradeToCurrentTemplate({ document: source })
    expect(result.ok && result.changed).toBe(true)
    if (!result.ok) return
    expect(result.document.template).toEqual({ id: 'overall', version: 2 })
    // The panel is wider unrolled, so the same word is a smaller share of it.
    const word = result.document.panels.front!.layers[0] as { x: number; scale: number }
    expect(word.scale).toBeLessThan(0.2)
    expect(word.x).toBeCloseTo(0.5, 1)
  })

  it('moves an @1 tee onto the current real tee, keeping every mark on its side of the body', () => {
    const result = upgradeToCurrentTemplate({ document: teeOn({ version: 1 }) })

    expect(result.ok && result.changed).toBe(true)
    expect(canUpgradeTemplate({ document: teeOn({ version: 1 }) })).toBe(true)
    if (!result.ok) return

    expect(result.document.template).toEqual({ id: 'tee-crew-short', version: 7 })
    // The front never mirrored: unchanged.
    expect(result.document.panels.front!.layers[0]).toMatchObject({ x: 0.3, rotation: 0.4 })
    // @1 stored the back in render space; @4 mirrors it, so the content flips back.
    expect(result.document.panels.back!.layers[0]).toMatchObject({ x: 0.8, rotation: -0.3 })
    const ink = result.document.panels.back!.layers[1]
    expect(ink?.kind === 'paint' ? ink.strokes[0]!.points : null).toEqual([0.9, 0.2, 0.75, 0.4])
  })

  it('re-pins the procedural @2 and @3 with their stored placements unchanged (their back already mirrors)', () => {
    for (const version of [2, 3]) {
      const source = teeOn({ version })
      const result = upgradeToCurrentTemplate({ document: source })

      expect(result.ok && result.changed).toBe(true)
      if (!result.ok) return
      expect(result.document.panels).toEqual(source.panels)
    }
  })

  it('moves the real tee @4 and @5 to @7 keeping each mark\'s size and place on the cloth', () => {
    const to = currentTemplateFor({ templateId: 'tee-crew-short' })

    for (const version of [4, 5]) {
      const source = teeOn({ version })
      const result = upgradeToCurrentTemplate({ document: source })
      expect(result.ok && result.changed).toBe(true)
      if (!result.ok) return
      const from = resolveTemplate(source.template)
      if (!from.ok) throw new Error('unknown template')

      // On the cloth, in centimetres of the (shared) panel height: atlas pixels over pixels per height.
      const onCloth = (manifest: typeof to, panel: string, layer: { x: number; scale: number }) => {
        const region = manifest.regions[panel]!
        const perHeight = (region.uv.v1 - region.uv.v0) * manifest.atlas.height
        return {
          size: (layer.scale * manifest.atlas.width) / perHeight,
          fromMiddle: (layer.x - 0.5) * region.surface!.panelAspect,
        }
      }

      const before = source.panels.front!.layers[0] as { x: number; scale: number }
      const after = result.document.panels.front!.layers[0] as { x: number; scale: number }
      const was = onCloth(from.manifest, 'front', before)
      const now = onCloth(to, 'front', after)
      expect(now.size).toBeCloseTo(was.size, 6)
      expect(now.fromMiddle).toBeCloseTo(was.fromMiddle, 6)
      expect(after.scale).not.toBeCloseTo(before.scale, 3)
    }
  })

  it('moves the tee @6 to @7: the body is untouched, and a sleeve mark stays where it was on the cloth but now reads upright', () => {
    const source = teeOn({ version: 6 })
    source.panels.left!.layers.push(
      { id: 'word-sleeve', kind: 'text', content: 'FLP', face: 'sans', color: '#111111', visible: true, opacity: 1, x: 0.5, y: 0.8, scale: 0.05, rotation: 0.2 },
      {
        id: 'ink-sleeve',
        kind: 'paint',
        visible: true,
        opacity: 1,
        strokes: [{ id: 's2', tool: 'brush', color: '#111111', width: 4, opacity: 1, points: [0.4, 0.7, 0.5, 0.9] }],
      },
    )
    const result = upgradeToCurrentTemplate({ document: source })
    expect(result.ok && result.changed).toBe(true)
    expect(upgradeKeepsSize({ document: source })).toBe(true)
    if (!result.ok) return

    // Front and back are the same on both: nothing moves.
    expect(result.document.panels.front).toEqual(source.panels.front)
    expect(result.document.panels.back).toEqual(source.panels.back)

    // @6 ran the sleeve's panel down the arm, so y 0.8 sat near the cuff; on
    // @7 (up the arm) the same place is low on the panel. Same size, same turn.
    const [word, ink] = result.document.panels.left!.layers as unknown as [{ x: number; y: number; scale: number; rotation: number }, { kind: 'paint'; strokes: Array<{ points: number[]; width: number }> }]
    expect(word.y).toBeLessThan(0.35)
    expect(Math.abs(word.x - 0.5)).toBeLessThan(0.06)
    expect(word.scale).toBeCloseTo(0.05, 2)
    expect(word.rotation).toBe(0.2)
    // A drawing moves as one piece and keeps its shape: its stroke still rises from first point to last.
    const [x0, y0, x1, y1] = ink.strokes[0]!.points as [number, number, number, number]
    expect(y1).toBeGreaterThan(y0)
    expect((y1 - y0) / (x1 - x0)).toBeCloseTo((0.9 - 0.7) / (0.5 - 0.4), 0)
    expect((y0 + y1) / 2).toBeLessThan(0.4)
  })

  it('says marks keep their size only when coming from the real tee', () => {
    expect(upgradeKeepsSize({ document: teeOn({ version: 6 }) })).toBe(true)
    expect(upgradeKeepsSize({ document: teeOn({ version: 5 }) })).toBe(true)
    expect(upgradeKeepsSize({ document: teeOn({ version: 4 }) })).toBe(true)
    expect(upgradeKeepsSize({ document: teeOn({ version: 2 }) })).toBe(false)
  })

  it('leaves a design already on the newest version alone', () => {
    const document = teeOn({ version: 7 })

    expect(upgradeToCurrentTemplate({ document })).toEqual({ ok: true, document, changed: false })
    expect(canUpgradeTemplate({ document })).toBe(false)
  })
})

describe('trousers @1 to @2 (15 Dec: depth at the seat and thighs, a waistband on the figure)', () => {
  function trousersOn({ version }: { version: number }) {
    const document = createEmptyCanonicalDocument({ templateId: 'trousers', version })
    document.panels.front!.layers.push({ id: 'word-front', kind: 'text', content: 'HIP', face: 'display', color: '#111111', visible: true, opacity: 1, x: 0.3, y: 0.8, scale: 0.15, rotation: 0.2 })
    return document
  }

  it('a design saved on @1 stays on it until moved, and is offered @2 with every mark where it was', () => {
    expect(currentTemplateFor({ templateId: 'trousers' }).version).toBe(2)
    const saved = trousersOn({ version: 1 })
    expect(saved.template).toEqual({ id: 'trousers', version: 1 })
    expect(canUpgradeTemplate({ document: saved })).toBe(true)
    // The same print layout on both: marks keep their size and place.
    expect(upgradeKeepsSize({ document: saved })).toBe(true)
    const moved = upgradeToCurrentTemplate({ document: saved })
    expect(moved.ok && moved.changed).toBe(true)
    if (!moved.ok) return
    expect(moved.document.template).toEqual({ id: 'trousers', version: 2 })
    expect(moved.document.panels.front!.layers[0]).toMatchObject({ x: 0.3, y: 0.8, scale: 0.15, rotation: 0.2 })
    expect(canUpgradeTemplate({ document: moved.document })).toBe(false)
  })

  it('the offer names the trousers, not a T-shirt, and says what is new', () => {
    const copy = upgradeCopy({ templateId: 'trousers', keepsSize: true })
    expect(copy.offer).toBe('This design is on our earlier Trousers. The new ones have depth at the seat and thighs, and the waistband sits on the figure; your marks keep their size and place. Undo takes it back.')
    expect(copy.button).toBe('Use the new Trousers')
    expect(copy.done).not.toMatch(/T-shirt/)
    expect(upgradeCopy({ templateId: 'tee-crew-short', keepsSize: true }).button).toBe('Use the new 3D T-shirt')
  })
})

describe('the zip jacket @1 to @2 (19 Dec, client: printed all round, sleeves phased from the body)', () => {
  function jacketOn({ version }: { version: number }) {
    const document = createEmptyCanonicalDocument({ templateId: 'coat', version })
    document.panels.front!.layers.push({ id: 'word-front', kind: 'text', content: 'ZIP', face: 'display', color: '#111111', visible: true, opacity: 1, x: 0.3, y: 0.6, scale: 0.2, rotation: 0.2 })
    document.panels.left!.layers.push({ id: 'word-sleeve', kind: 'text', content: 'L', face: 'sans', color: '#111111', visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 0.05, rotation: 0 })
    return document
  }

  it('a design saved on @1 stays on it until moved, and is offered @2', () => {
    expect(currentTemplateFor({ templateId: 'coat' }).version).toBe(2)
    expect(createEmptyCanonicalDocument({ templateId: 'coat' }).template).toEqual({ id: 'coat', version: 2 })
    const saved = jacketOn({ version: 1 })
    expect(resolveTemplate(saved.template).ok).toBe(true)
    expect(canUpgradeTemplate({ document: saved })).toBe(true)
    // The same model, so each mark keeps its real size and place.
    expect(upgradeKeepsSize({ document: saved })).toBe(true)
  })

  /**
   * @1 has no print-space frames, so a mark moves by each panel's true
   * proportions (`physicalMapping`'s other path): its height share stays,
   * its distance from the panel's middle in centimetres stays (the wrapped
   * panels are wider, so it moves toward the middle in shares), and its size
   * follows the panel's pixels per centimetre.
   */
  it('each mark keeps its height, its distance from the middle and its size on the cloth', () => {
    const v1 = resolveTemplate({ id: 'coat', version: 1 })
    const v2 = resolveTemplate({ id: 'coat', version: 2 })
    if (!v1.ok || !v2.ok) throw new Error('coat versions')
    const moved = upgradeToCurrentTemplate({ document: jacketOn({ version: 1 }) })
    expect(moved.ok && moved.changed).toBe(true)
    if (!moved.ok) return
    expect(moved.document.template).toEqual({ id: 'coat', version: 2 })

    for (const [panel, id, x, scale] of [['front', 'word-front', 0.3, 0.2], ['left', 'word-sleeve', 0.5, 0.05]] as const) {
      const [a, b] = [v1.manifest.regions[panel]!, v2.manifest.regions[panel]!]
      const layer = moved.document.panels[panel]!.layers.find((entry) => entry.id === id) as { x: number; y: number; scale: number; rotation: number }
      expect(layer.y, panel).toBeCloseTo(panel === 'front' ? 0.6 : 0.5, 6)
      expect((layer.x - 0.5) * b.surface!.panelAspect, panel).toBeCloseTo((x - 0.5) * a.surface!.panelAspect, 6)
      const perHeight = (manifest: typeof v1.manifest, region: typeof a) => (region.uv.v1 - region.uv.v0) * manifest.atlas.height
      expect(layer.scale / perHeight(v2.manifest, b), panel).toBeCloseTo(scale / perHeight(v1.manifest, a), 8)
    }
    expect(canUpgradeTemplate({ document: moved.document })).toBe(false)
  })

  it('the offer names the zip jacket and says what is new', () => {
    const copy = upgradeCopy({ templateId: 'coat', keepsSize: true })
    expect(copy.offer).toBe('This design is on our earlier Zip jacket. The new one prints right round the body and both sleeves, and a pattern on the sleeves meets the body’s at the shoulder; your marks keep their size and place. Undo takes it back.')
    expect(copy.button).toBe('Use the new Zip jacket')
  })
})
