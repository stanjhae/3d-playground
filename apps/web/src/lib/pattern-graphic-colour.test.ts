import { beforeEach, describe, expect, test } from 'vitest'

import { applyCanonicalCommand, createCanonicalStack } from './canonical-commands'
import {
  CANONICAL_LIMITS,
  IMAGE_RECOLOR_MAX,
  createEmptyCanonicalDocument,
  validateCanonicalDocument,
} from './canonical-document'
import { applyCommand, createCommandStack } from './design-commands'
import { createEmptyDocument } from './design-document'
import { getCanonicalDocument, useEditorStore } from './editor-store'
import { toRenderDocument } from './render-projection'
import { listLayerSrcs } from './layer-images'

/**
 * Pattern colours, size and turn on the cloth, and recoloured graphics
 * (2 Dec): saved, valid, one undo step each, and older designs unchanged.
 */

const store = () => useEditorStore.getState()
const GRAPHIC = '/graphics/cross-maltese.svg'

function issuesOf(document: unknown) {
  const result = validateCanonicalDocument({ value: document })
  return result.ok ? [] : result.issues.map((issue) => `${issue.path}: ${issue.message}`)
}

function withImage(extra: Record<string, unknown>) {
  const document = createEmptyCanonicalDocument() as unknown as { panels: { front: { layers: unknown[] } } }
  document.panels.front.layers = [
    { id: 'img', kind: 'image', visible: true, opacity: 1, assetId: 'asset_lib_cross-maltese', aspect: 1, x: 0.5, y: 0.5, scale: 0.3, rotation: 0, ...extra },
  ]
  return document
}

describe('the validator', () => {
  test('takes a recolour of lowercase colours, and refuses bad ones', () => {
    expect(issuesOf(withImage({ recolor: { '#1a1c22': '#6b1d2a' } }))).toEqual([])
    expect(issuesOf(withImage({ recolor: {} }))).toEqual(['$.panels.front.layers[0].recolor: empty; leave it out'])
    expect(issuesOf(withImage({ recolor: { '#1A1C22': '#6b1d2a' } })).length).toBe(1)
    expect(issuesOf(withImage({ recolor: { '#1a1c22': 'red' } })).length).toBe(1)
    expect(issuesOf(withImage({ recolor: { '#1a1c22': '#1a1c22' } })).length).toBe(1)
    expect(issuesOf(withImage({ recolor: ['#1a1c22'] })).length).toBe(1)

    const many = Object.fromEntries(
      Array.from({ length: IMAGE_RECOLOR_MAX + 1 }, (_, index) => [`#0000${index.toString(16).padStart(2, '0')}`, '#ffffff']),
    )
    expect(issuesOf(withImage({ recolor: many })).length).toBe(1)
  })

  test('takes a turned check or motif, and an upright one only without the field', () => {
    const document = createEmptyCanonicalDocument()
    document.base = { kind: 'check', colors: ['#f4ead4', '#1f2a44'], period: 0.1, angle: 0.5 }
    expect(issuesOf(document)).toEqual([])
    document.base = { kind: 'motif', motif: 'leopard', colors: ['#c4a15a', '#1a1c22'], period: 0.3, angle: -1 }
    expect(issuesOf(document)).toEqual([])
    document.base = { kind: 'motif', motif: 'leopard', colors: ['#c4a15a', '#1a1c22'], period: 0.3, angle: 0 }
    expect(issuesOf(document)).toEqual(['$.base.angle: equal to 0; leave it out'])
    document.base = { kind: 'check', colors: ['#f4ead4', '#1f2a44'], period: 0.1, angle: 9 }
    expect(issuesOf(document).length).toBe(1)
  })

  test('older designs, with neither field, still validate unchanged', () => {
    const document = createEmptyCanonicalDocument()
    document.base = { kind: 'motif', motif: 'dots', colors: ['#f4ead4', '#1f2a44'], period: 0.08 }
    expect(issuesOf(document)).toEqual([])
    expect(issuesOf(withImage({}))).toEqual([])
  })
})

describe('the canonical command', () => {
  test('replaces the swaps whole, drops a swap for the same colour, and null removes them', () => {
    let stack = createCanonicalStack({ document: withImage({}) as never })
    const step = (recolor: Record<string, string> | null) => {
      const result = applyCanonicalCommand({ stack, command: { type: 'updateLayer', layerId: 'img', patch: { recolor: recolor as never } } })
      expect(result.ok).toBe(true)
      stack = result.stack
      return stack.document.panels.front!.layers[0] as { recolor?: Record<string, string> }
    }

    expect(step({ '#1a1c22': '#6b1d2a', '#c3161c': '#c3161c' }).recolor).toEqual({ '#1a1c22': '#6b1d2a' })
    expect('recolor' in step({ '#1a1c22': '#1a1c22' })).toBe(false)
    step({ '#1a1c22': '#6b1d2a' })
    expect('recolor' in step(null)).toBe(false)
  })

  test('is refused on a word', () => {
    const document = createEmptyCanonicalDocument()
    document.panels.front.layers = [
      { id: 'w', kind: 'text', visible: true, opacity: 1, content: 'A', face: 'display', color: '#1a1c22', x: 0.5, y: 0.5, scale: 0.2, rotation: 0 },
    ]
    const result = applyCanonicalCommand({
      stack: createCanonicalStack({ document }),
      command: { type: 'updateLayer', layerId: 'w', patch: { recolor: { '#1a1c22': '#ffffff' } } },
    })
    expect(result.ok).toBe(false)
  })
})

describe('recolouring a graphic in the studio', () => {
  beforeEach(() => {
    store().reset()
    store().setPaintPanel({ paintPanel: 'front' })
    store().addGraphic({ src: GRAPHIC })
  })

  const graphic = () => {
    const layer = store().document.layers.find((entry) => entry.kind === 'graphic')
    if (!layer || layer.kind !== 'graphic') throw new Error('no graphic')
    return layer
  }
  const saved = () => getCanonicalDocument().panels.front.layers.find((entry) => entry.kind === 'image') as { recolor?: Record<string, string> }

  test('a swap is saved, drawn from its own image, valid and one undo step', () => {
    const steps = store().undoCount
    store().updateLayer({ layerId: graphic().id, patch: { recolor: { '#1A1C22': '#6b1d2a' } } })
    expect(store().undoCount).toBe(steps + 1)
    expect(saved().recolor).toEqual({ '#1a1c22': '#6b1d2a' })
    expect(graphic().recolor).toEqual({ '#1a1c22': '#6b1d2a' })
    expect(validateCanonicalDocument({ value: getCanonicalDocument() }).ok).toBe(true)
    expect(listLayerSrcs({ document: store().document })).toEqual([`${GRAPHIC}#recolor=1a1c22-6b1d2a`])

    // The same swaps again change nothing, so add no step.
    store().updateLayer({ layerId: graphic().id, patch: { recolor: { '#1a1c22': '#6b1d2a' } } })
    expect(store().undoCount).toBe(steps + 1)

    store().undoLast()
    expect('recolor' in saved()).toBe(false)
    expect(listLayerSrcs({ document: store().document })).toEqual([GRAPHIC])
  })

  test('Original colours leaves the field out', () => {
    store().updateLayer({ layerId: graphic().id, patch: { recolor: { '#1a1c22': '#6b1d2a' } } })
    store().updateLayer({ layerId: graphic().id, patch: { recolor: null } })
    expect('recolor' in saved()).toBe(false)
  })

  test('a copy keeps its colours', () => {
    store().updateLayer({ layerId: graphic().id, patch: { recolor: { '#1a1c22': '#6b1d2a' } } })
    store().duplicateLayer({ layerId: graphic().id })
    const images = getCanonicalDocument().panels.front.layers.filter((entry) => entry.kind === 'image')
    expect(images).toHaveLength(2)
    expect(images.map((entry) => (entry as { recolor?: unknown }).recolor)).toEqual([{ '#1a1c22': '#6b1d2a' }, { '#1a1c22': '#6b1d2a' }])
  })

  test('the render projection carries the swaps', () => {
    const document = withImage({ recolor: { '#1a1c22': '#6b1d2a' } })
    const projected = toRenderDocument({ document: document as never, assetSources: { 'asset_lib_cross-maltese': GRAPHIC } }).document
    expect(projected.layers.find((layer) => layer.kind === 'graphic')).toMatchObject({ recolor: { '#1a1c22': '#6b1d2a' } })
  })
})

describe('recolouring on the legacy stack', () => {
  test('the v1 command keeps the swaps in one form', () => {
    const document = createEmptyDocument({ garmentId: 'tee' })
    document.layers.push({ id: 'g', kind: 'graphic', panel: 'front', src: GRAPHIC, x: 0.5, y: 0.5, scale: 0.3, rotation: 0, opacity: 1, visible: true })
    const next = applyCommand({ stack: createCommandStack({ document }), command: { type: 'updateLayer', layerId: 'g', patch: { recolor: { '#FFF': '#000' } } } })
    expect(next.document.layers.find((layer) => layer.id === 'g')).toMatchObject({ recolor: { '#ffffff': '#000000' } })
    const back = applyCommand({ stack: next, command: { type: 'updateLayer', layerId: 'g', patch: { recolor: null } } })
    expect('recolor' in back.document.layers.find((layer) => layer.id === 'g')!).toBe(false)
  })
})

describe('the cloth pattern’s colours, size and turn', () => {
  beforeEach(() => {
    store().reset()
  })

  const base = () => getCanonicalDocument().base

  test('each change is saved, valid, one undo step, and kept when the pattern changes', () => {
    store().setBasePattern({ patternId: 'leopard' })
    const steps = store().undoCount

    store().setBaseStyle({ colors: ['#C4A15A', '#1a1c22'] })
    store().setBaseStyle({ period: 0.3 })
    store().setBaseStyle({ angle: Math.PI / 4 })
    expect(store().undoCount).toBe(steps + 3)
    expect(base()).toMatchObject({ kind: 'motif', motif: 'leopard', colors: ['#c4a15a', '#1a1c22'], period: 0.3, angle: Math.PI / 4 })
    expect(store().garmentBase).toEqual(base())
    expect(validateCanonicalDocument({ value: getCanonicalDocument() }).ok).toBe(true)

    // The projected stamps take the turn and the second colour.
    const stamp = store().document.layers.find((layer) => layer.id === 'base-fill-front')
    expect(stamp).toMatchObject({ kind: 'pattern', patternId: 'leopard', color: '#1a1c22', period: 0.3 })

    // A different pattern keeps the colours, size and turn.
    store().setBasePattern({ patternId: 'check' })
    expect(base()).toMatchObject({ kind: 'check', colors: ['#c4a15a', '#1a1c22'], period: 0.3, angle: Math.PI / 4 })

    store().undoLast()
    store().undoLast()
    expect(base()).toMatchObject({ kind: 'motif', period: 0.3 })
    expect('angle' in base()).toBe(false)
  })

  test('upright again leaves the angle out; sizes are held to the limits', () => {
    store().setBasePattern({ patternId: 'check' })
    store().setBaseStyle({ angle: 1 })
    store().setBaseStyle({ angle: 0 })
    expect('angle' in base()).toBe(false)

    store().setBaseStyle({ period: 9 })
    expect(base()).toMatchObject({ period: CANONICAL_LIMITS.maxPatternPeriod })
  })

  test('stripes keep their required angle, and −180° is the same turn as 180°', () => {
    store().setBasePattern({ patternId: 'stripe' })
    store().setBaseStyle({ angle: -Math.PI })
    expect(base()).toMatchObject({ kind: 'stripes', angle: Math.PI })
    store().setBaseStyle({ angle: 0 })
    expect(base()).toMatchObject({ kind: 'stripes', angle: 0 })
  })

  test('a solid base, or no change, adds no step', () => {
    const steps = store().undoCount
    store().setBaseStyle({ period: 0.2 })
    expect(store().undoCount).toBe(steps)

    store().setBasePattern({ patternId: 'stripe' })
    const patterned = store().undoCount
    store().setBaseStyle({ period: (base() as { period: number }).period })
    expect(store().undoCount).toBe(patterned)
  })
})
