import { describe, expect, test } from 'vitest'

import { type GraphicLayer, type TextLayer, createEmptyDocument, createObjectId } from './design-document'
import {
  NEW_WORD_PANEL_SHARE,
  applyLayerEdit,
  canvasLayerFrame,
  fittedTextScale,
  hitLayerHandle,
  hitPlaceableLayer,
  ROTATE_CURSOR,
  layerBox,
  dragReadout,
  layerCursor,
  layerHandleLocal,
  layerMostlyOffPanel,
  layerOffPanel,
  layerShareOnPanel,
  layerVoice,
  placedType,
  rotateHandleBelow,
  wordEditorWidth,
  wordEditShouldCommit,
} from './layer-hit'

describe('layer hit', () => {
  test('finds a word you can move', () => {
    const document = createEmptyDocument({ garmentId: 'tee' })
    const layerId = createObjectId({ prefix: 'word' })
    document.layers.push({
      id: layerId,
      kind: 'text',
      panel: 'front',
      content: 'FLV',
      face: 'display',
      color: '#1a1c22',
      x: 0.5,
      y: 0.4,
      scale: 0.12,
      rotation: 0,
      opacity: 1,
      visible: true,
    })

    const hit = hitPlaceableLayer({
      document,
      panel: 'front',
      x: 0.5,
      y: 0.4,
    })

    expect(hit?.id).toBe(layerId)
    expect(
      hitLayerHandle({
        layer: hit!,
        x: 0.5,
        y: 0.4,
      }),
    ).toBe('move')
    expect(layerVoice({ layer: hit! })).toBe('FLV')
  })

  test('zoomed in, a handle reaches as far on screen, not as far on the panel', () => {
    const layer = {
      id: 'small',
      kind: 'graphic' as const,
      panel: 'front' as const,
      src: 'data:image/png;base64,abc',
      x: 0.5,
      y: 0.5,
      scale: 0.05,
      rotation: 0,
      opacity: 1,
      visible: true,
    }
    const corner = layerHandleLocal({ layer }).scale
    // Just below the scale corner, outside the box.
    const press = { x: layer.x + corner.x, y: layer.y + corner.y - 0.02 }

    expect(hitLayerHandle({ layer, ...press })).toBe('scale')
    expect(hitLayerHandle({ layer, ...press, zoom: 4 })).toBeNull()
    // Right on the corner still grabs it.
    expect(hitLayerHandle({ layer, x: layer.x + corner.x, y: layer.y + corner.y, zoom: 4 })).toBe('scale')
  })

  test('applies a live edit without flattening the document', () => {
    const document = createEmptyDocument({ garmentId: 'tee' })
    const layerId = createObjectId({ prefix: 'mark' })
    document.layers.push({
      id: layerId,
      kind: 'graphic',
      panel: 'front',
      src: 'data:image/png;base64,abc',
      x: 0.5,
      y: 0.5,
      scale: 0.2,
      rotation: 0,
      opacity: 1,
      visible: true,
    })

    const next = applyLayerEdit({
      document,
      edit: {
        layerId,
        x: 0.3,
        y: 0.6,
        scale: 0.25,
        rotation: 0.1,
      },
    })
    const edited = next.layers.find((layer) => layer.id === layerId)
    const original = document.layers.find((layer) => layer.id === layerId)

    expect(edited && edited.kind === 'graphic' ? edited.x : null).toBe(0.3)
    expect(original && original.kind === 'graphic' ? original.x : null).toBe(0.5)
  })

  test('drawn frame and hit handles share one box', () => {
    const layer = {
      id: 'word-long',
      kind: 'text' as const,
      panel: 'front' as const,
      content: 'MIDNIGHT',
      face: 'display' as const,
      color: '#1a1c22',
      x: 0.5,
      y: 0.4,
      scale: 0.12,
      rotation: 0,
      opacity: 1,
      visible: true,
    }
    const box = layerBox({ layer })
    const frame = canvasLayerFrame({
      layer,
      width: 360,
      height: 420,
    })
    const handles = layerHandleLocal({ layer })

    expect(frame.width / 360).toBeCloseTo(box.width)
    expect(frame.height / 420).toBeCloseTo(box.height)
    expect(
      hitLayerHandle({
        layer,
        x: layer.x + handles.scale.x,
        y: layer.y + handles.scale.y,
      }),
    ).toBe('scale')
    expect(
      hitLayerHandle({
        layer,
        x: layer.x + handles.rotate.x,
        y: layer.y + handles.rotate.y,
      }),
    ).toBe('rotate')
  })

  test('names a stripe you can move', () => {
    const document = createEmptyDocument({ garmentId: 'tee' })
    const layerId = createObjectId({ prefix: 'print' })
    document.layers.push({
      id: layerId,
      kind: 'pattern',
      patternId: 'stripe',
      panel: 'front',
      color: '#1a1c22',
      x: 0.5,
      y: 0.5,
      scale: 0.4,
      rotation: 0,
      opacity: 1,
      visible: true,
    })

    const hit = hitPlaceableLayer({
      document,
      panel: 'front',
      x: 0.5,
      y: 0.5,
    })

    expect(hit?.kind).toBe('pattern')
    expect(layerVoice({ layer: hit! })).toBe('Stripe')
  })

  test('type only places a word that was written', () => {
    expect(placedType({ typeDraft: '' })).toBeNull()
    expect(placedType({ typeDraft: '   ' })).toBeNull()
    expect(placedType({ typeDraft: 'FLV' })).toBe('FLV')
    expect(placedType({ typeDraft: '  house  ' })).toBe('house')
  })

  test('a word edit does not write back after undo', () => {
    expect(
      wordEditShouldCommit({
        layerContent: 'FLV',
        editStartContent: 'FLV',
      }),
    ).toBe(true)
    expect(
      wordEditShouldCommit({
        layerContent: 'HOUSE',
        editStartContent: 'FLV',
      }),
    ).toBe(false)
  })

  test('a wide image selects its own box, not a square (#154)', () => {
    const image = {
      id: 'mark-wide',
      kind: 'graphic' as const,
      panel: 'front' as const,
      src: 'blob:wide',
      x: 0.5,
      y: 0.5,
      scale: 0.4,
      rotation: 0,
      opacity: 1,
      visible: true,
      aspect: 2,
    }

    expect(layerBox({ layer: image })).toEqual({ width: 0.4, height: 0.2 })
    expect(layerBox({ layer: { ...image, aspect: 0.5 } })).toEqual({ width: 0.2, height: 0.4 })
    expect(layerBox({ layer: { ...image, aspect: undefined } })).toEqual({ width: 0.4, height: 0.4 })
  })
})

describe('wordEditorWidth', () => {
  test('fits the word being edited, within the panel', () => {
    // A short word in large type: its frame is narrow, the box still fits it.
    expect(wordEditorWidth({ frameShare: 0.1, length: 4 })).toBe('min(100%, max(18%, calc(5ch + 1.5rem)))')
    expect(wordEditorWidth({ frameShare: 0.5, length: 12 })).toBe('min(100%, max(50%, calc(13ch + 1.5rem)))')
    expect(wordEditorWidth({ frameShare: 0, length: 0 })).toBe('min(100%, max(18%, calc(4ch + 1.5rem)))')
  })
})

describe('how much of a layer is on its panel', () => {
  const graphic = (extra: Partial<GraphicLayer> = {}): GraphicLayer => ({
    id: 'g',
    kind: 'graphic',
    panel: 'front',
    src: 'x',
    x: 0.5,
    y: 0.5,
    scale: 0.2,
    rotation: 0,
    opacity: 1,
    visible: true,
    surface: { stretchY: 0.879, panelAspect: 0.611 },
    ...extra,
  })

  test('all of it in the middle, and about a quarter in a corner', () => {
    expect(layerShareOnPanel({ layer: graphic() })).toBe(1)
    expect(layerShareOnPanel({ layer: graphic({ x: 0, y: 0 }) })).toBeCloseTo(0.25, 1)
    expect(layerShareOnPanel({ layer: graphic({ x: 0.5, y: 0 }) })).toBeCloseTo(0.5, 1)
  })

  test('warns in a corner, not at an edge or in the middle', () => {
    expect(layerMostlyOffPanel({ layer: graphic({ x: 0, y: 1 }) })).toBe(true)
    expect(layerMostlyOffPanel({ layer: graphic({ x: 0, y: 0.5 }) })).toBe(false)
    expect(layerMostlyOffPanel({ layer: graphic() })).toBe(false)
  })

  test('names a layer that crosses the print edge, short of mostly off', () => {
    expect(layerOffPanel({ layer: graphic({ x: 0, y: 1 }) })).toBe('mostly')
    expect(layerOffPanel({ layer: graphic({ x: 0, y: 0.5 }) })).toBe('edge')
    expect(layerOffPanel({ layer: graphic() })).toBeNull()
  })

  test('a turn counts on the cloth, so a layer turned in a corner is still counted', () => {
    const turned = layerShareOnPanel({ layer: graphic({ x: 0, y: 0, rotation: Math.PI / 4 }) })
    expect(turned).toBeGreaterThan(0.15)
    expect(turned).toBeLessThan(0.35)
  })

  test('near the top of the panel the rotate handle sits below the box, where a press reaches it', () => {
    const near = (y: number) => ({
      id: 'mark-top',
      kind: 'graphic' as const,
      panel: 'front' as const,
      src: 'data:image/png;base64,abc',
      x: 0.5,
      y,
      scale: 0.2,
      rotation: 0,
      opacity: 1,
      visible: true,
    })

    expect(rotateHandleBelow({ layer: near(0.5) })).toBe(false)
    expect(layerHandleLocal({ layer: near(0.5) }).rotate.y).toBeGreaterThan(0)

    const top = near(0.9)
    const handles = layerHandleLocal({ layer: top })
    expect(rotateHandleBelow({ layer: top })).toBe(true)
    expect(handles.rotate.y).toBeLessThan(0)
    // On the panel, and still found as the rotate handle.
    expect(top.y + handles.rotate.y).toBeGreaterThan(0)
    expect(hitLayerHandle({ layer: top, x: top.x, y: top.y + handles.rotate.y })).toBe('rotate')
  })

  test('a press can find a locked item when asked, to say why it stays put', () => {
    const document = createEmptyDocument({ garmentId: 'tee' })
    document.layers.push({
      id: 'mark-locked',
      kind: 'graphic',
      panel: 'front',
      src: 'data:image/png;base64,abc',
      x: 0.5,
      y: 0.5,
      scale: 0.2,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: true,
    })

    expect(hitPlaceableLayer({ document, panel: 'front', x: 0.5, y: 0.5 })).toBeNull()
    expect(hitPlaceableLayer({ document, panel: 'front', x: 0.5, y: 0.5, withLocked: true })?.id).toBe('mark-locked')
  })

  test('a live edit carried onto another panel shows there, measured on its surface', () => {
    const document = createEmptyDocument({ garmentId: 'tee' })
    document.layers.push({
      id: 'mark-carried',
      kind: 'graphic',
      panel: 'front',
      src: 'data:image/png;base64,abc',
      x: 0.5,
      y: 0.5,
      scale: 0.2,
      rotation: 0,
      opacity: 1,
      visible: true,
      surface: { stretchY: 1, panelAspect: 0.6 },
    })
    const surface = { stretchY: 1.2, panelAspect: 1.4 }
    const live = applyLayerEdit({
      document,
      edit: { layerId: 'mark-carried', x: 0.1, y: 0.6, scale: 0.2, rotation: 0, panel: 'left', surface },
    })

    expect(live.layers.at(-1)).toMatchObject({ panel: 'left', x: 0.1, surface })
  })
})

describe('stretched layers (reader R2)', () => {
  const mark: GraphicLayer = {
    id: 'mark',
    kind: 'graphic',
    panel: 'front',
    src: '/a.png',
    x: 0.5,
    y: 0.5,
    scale: 0.2,
    rotation: 0,
    opacity: 1,
    visible: true,
  }

  test('scaleY sets the height of the box; scale keeps the width', () => {
    expect(layerBox({ layer: { ...mark, scaleY: 0.5 } })).toEqual({ width: 0.2, height: 0.5 })
    expect(layerBox({ layer: { ...mark, aspect: 2, scaleY: 0.5 } })).toEqual({ width: 0.2, height: 0.25 })
    expect(layerBox({ layer: { ...mark, aspect: 0.5, scaleY: 0.5 } })).toEqual({ width: 0.1, height: 0.5 })
  })

  test('a uniform layer keeps its box', () => {
    expect(layerBox({ layer: mark })).toEqual({ width: 0.2, height: 0.2 })
    expect(layerBox({ layer: { ...mark, aspect: 2 } })).toEqual({ width: 0.2, height: 0.1 })
  })

  test('a stretched word is taller, not wider', () => {
    const { src: _src, ...rest } = mark
    const word = { ...rest, kind: 'text' as const, content: 'FLP', face: 'sans' as const, color: '#1a1c22', scale: 0.1 }
    const plain = layerBox({ layer: word })
    const tall = layerBox({ layer: { ...word, scaleY: 0.3 } })

    expect(tall.width).toBe(plain.width)
    expect(tall.height).toBeCloseTo(0.27)
  })
})

describe('image layer names (tester pass 3)', () => {
  const image = (patch: Partial<GraphicLayer> = {}): GraphicLayer => ({
    id: 'mark_1',
    kind: 'graphic',
    panel: 'front',
    src: '/graphics/flame-rise.svg',
    x: 0.5,
    y: 0.5,
    scale: 0.2,
    rotation: 0,
    opacity: 1,
    visible: true,
    ...patch,
  })

  test('a library graphic is named for its label, not "Mark"', () => {
    expect(layerVoice({ layer: image() })).toBe('Rising Flame')
  })

  test('an upload or a placeholder is an "Image"', () => {
    expect(layerVoice({ layer: image({ src: 'data:image/png;base64,iVBORw0KGgo=' }) })).toBe('Image')
    expect(layerVoice({ layer: image({ src: '', missing: true }) })).toBe('Image')
  })

  test('a saved design that stored the old default shows the derived name; a chosen name stays', () => {
    expect(layerVoice({ layer: image({ label: 'Mark' }) })).toBe('Rising Flame')
    expect(layerVoice({ layer: image({ label: 'Back logo' }) })).toBe('Back logo')
  })
})

describe('a new word starts inside its panel (audit: "MAISON" read "AISO")', () => {
  const word = ({ content, surface }: { content: string; surface?: TextLayer['surface'] }): TextLayer => ({
    id: 'word-new',
    kind: 'text',
    panel: 'front',
    content,
    face: 'display',
    color: '#1a1c22',
    x: 0.5,
    y: 0.4,
    scale: 0.12,
    rotation: 0,
    opacity: 1,
    visible: true,
    ...(surface ? { surface } : {}),
  })
  const narrow = { stretchY: 1, panelAspect: 0.4, uv: { u0: 0.1, v0: 0, u1: 0.35, v1: 1 } }

  test('a short word keeps its chosen size', () => {
    expect(fittedTextScale({ layer: word({ content: 'FLV' }) })).toBe(0.12)
  })

  test('a long word on a narrow panel shrinks to 80% of its width', () => {
    const layer = word({ content: 'MAISON', surface: narrow })
    expect(layerBox({ layer }).width).toBeGreaterThan(1)

    const scale = fittedTextScale({ layer })
    expect(scale).toBeLessThan(0.12)
    expect(layerBox({ layer: { ...layer, scale } }).width).toBeCloseTo(NEW_WORD_PANEL_SHARE, 2)
  })
})

describe('layer cursor', () => {
  function graphic({ rotation = 0 }: { rotation?: number } = {}): GraphicLayer {
    return {
      id: createObjectId({ prefix: 'graphic' }),
      kind: 'graphic',
      panel: 'front',
      src: '/graphics/star.svg',
      x: 0.5,
      y: 0.5,
      scale: 0.3,
      rotation,
      opacity: 1,
      visible: true,
    }
  }

  test('off the mark it leaves the canvas cursor alone', () => {
    expect(layerCursor({ layer: graphic(), handle: null })).toBeNull()
  })

  test('inside the mark it moves, on the round handle it turns', () => {
    expect(layerCursor({ layer: graphic(), handle: 'move' })).toBe('move')
    expect(layerCursor({ layer: graphic(), handle: 'rotate' })).toBe(ROTATE_CURSOR)
    expect(ROTATE_CURSOR).toMatch(/^url\("data:image\/svg\+xml,.+"\) 12 12, alias$/)
  })

  test('sides and the corner point the way they stretch', () => {
    const layer = graphic()
    expect(layerCursor({ layer, handle: 'left' })).toBe('ew-resize')
    expect(layerCursor({ layer, handle: 'right' })).toBe('ew-resize')
    expect(layerCursor({ layer, handle: 'top' })).toBe('ns-resize')
    expect(layerCursor({ layer, handle: 'bottom' })).toBe('ns-resize')
    // The scale handle is the bottom-right corner (`layerHandleLocal`).
    expect(layerHandleLocal({ layer }).scale.y).toBeLessThan(0)
    expect(layerCursor({ layer, handle: 'scale' })).toBe('nwse-resize')
  })

  test('the arrows turn with the mark', () => {
    const quarter = graphic({ rotation: Math.PI / 2 })
    expect(layerCursor({ layer: quarter, handle: 'right' })).toBe('ns-resize')
    expect(layerCursor({ layer: quarter, handle: 'top' })).toBe('ew-resize')

    const eighth = graphic({ rotation: Math.PI / 4 })
    // Clockwise: the right side's handle is now down and to the right.
    expect(layerCursor({ layer: eighth, handle: 'right' })).toBe('nwse-resize')
    expect(layerCursor({ layer: eighth, handle: 'top' })).toBe('nesw-resize')

    const half = graphic({ rotation: Math.PI })
    expect(layerCursor({ layer: half, handle: 'left' })).toBe('ew-resize')
  })

  test('a locked mark says it stays put', () => {
    expect(layerCursor({ layer: graphic(), handle: 'scale', locked: true })).toBe('not-allowed')
    expect(layerCursor({ layer: graphic(), handle: 'move', locked: true })).toBe('not-allowed')
  })
})

describe('drag readout', () => {
  const base = {
    id: 'g',
    kind: 'graphic' as const,
    panel: 'front' as const,
    src: '/graphics/star.svg',
    x: 0.5,
    y: 0.5,
    scale: 0.186,
    rotation: 0,
    opacity: 1,
    visible: true,
  }

  test('a move reads nothing', () => {
    expect(dragReadout({ layer: base, handle: 'move' })).toBeNull()
  })

  test('a resize reads width and height as the inspector does', () => {
    expect(dragReadout({ layer: base, handle: 'scale' })).toBe('W 18.6% · H 18.6%')
    expect(dragReadout({ layer: { ...base, scaleY: 0.208 }, handle: 'top' })).toBe('W 18.6% · H 20.8%')
  })

  test('a turn reads whole degrees', () => {
    expect(dragReadout({ layer: { ...base, rotation: Math.PI / 4 }, handle: 'rotate' })).toBe('45°')
    expect(dragReadout({ layer: { ...base, rotation: -0.0001 }, handle: 'rotate' })).toBe('0°')
  })
})

describe('touch reach on handles (8 Dec)', () => {
  const word = {
    id: 'w',
    kind: 'text' as const,
    panel: 'front' as const,
    content: 'HELLO',
    face: 'sans' as const,
    color: '#000',
    x: 0.5,
    y: 0.5,
    scale: 0.1,
    rotation: 0,
    opacity: 1,
    visible: true,
  }

  test('lets a finger take a corner it would miss with a cursor', async () => {
    const { hitLayerHandle, layerHandleLocal } = await import('./layer-hit')
    const corner = layerHandleLocal({ layer: word }).scale!
    // 0.06 of the panel out from the corner, beyond a cursor's reach.
    const at = { x: word.x + corner.x + Math.sign(corner.x) * 0.04, y: word.y + corner.y + Math.sign(corner.y) * 0.04 }
    expect(hitLayerHandle({ layer: word, ...at })).toBeNull()
    expect(hitLayerHandle({ layer: word, ...at, minReach: 0.08 })).toBe('scale')
  })

  test('still moves the mark from its middle', async () => {
    const { hitLayerHandle } = await import('./layer-hit')
    expect(hitLayerHandle({ layer: word, x: 0.5, y: 0.5, minReach: 0.5 })).toBe('move')
  })
})
