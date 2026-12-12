// Measures the procedural tee (@3); must load before the store.
import './testing/procedural-tee'
import { beforeEach, describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument } from './canonical-document'
import { createEmptyDesign } from './design-schema'
import { liveStrokeLayerId, noteNearestDrawView, useEditorStore } from './editor-store'
import { nearestPreset } from './studio-camera'

describe('useEditorStore', () => {
  beforeEach(() => {
    useEditorStore.getState().reset()
  })

  test('starts in design mode with the body live', () => {
    const state = useEditorStore.getState()

    expect(state.mode).toBe('design')
    expect(state.selectedMeshName).toBe('body')
    expect(state.garmentId).toBe('tee')
    expect(state.fabricId).toBeNull()
    expect(state.colorId).toBeNull()
    expect(state.overrides).toEqual([])
    expect(state.title).toBe('')
    expect(state.author).toBe('Guest')
    expect(state.lookSerial).toBe(1)
    expect(state.studioView).toBe('cloth')
  })

  test('setMode and selectMesh use named parameters', () => {
    useEditorStore.getState().setMode({ mode: 'atelier' })
    useEditorStore.getState().selectMesh({
      selectedMeshName: 'collar',
    })

    expect(useEditorStore.getState().mode).toBe('atelier')
    expect(useEditorStore.getState().selectedMeshName).toBe('collar')
  })

  // Per-mesh fabric is a legacy-stack feature (the house jacket).
  test('applyFabric is a no-op without a selection or known preset', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'jacket' })
    useEditorStore.getState().selectMesh({ selectedMeshName: null })
    useEditorStore.getState().applyFabric({
      fabricId: 'ivory-silk',
      colorId: 'ivory-silk',
    })

    expect(useEditorStore.getState().overrides).toEqual([])

    useEditorStore.getState().selectMesh({ selectedMeshName: 'collar' })
    useEditorStore.getState().applyFabric({
      fabricId: 'missing',
      colorId: 'also-missing',
    })

    expect(useEditorStore.getState().overrides).toEqual([])
  })

  // Per-part fabric lives on the legacy v1 stack, which only the house
  // jacket still uses; templated garments take one cloth colour.
  test('applyFabric appends an override from the fabric preset', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'jacket' })
    useEditorStore.getState().selectMesh({ selectedMeshName: 'collar' })
    useEditorStore.getState().applyFabric({
      fabricId: 'ivory-silk',
      colorId: 'ivory-silk',
    })

    expect(useEditorStore.getState().fabricId).toBe('ivory-silk')
    expect(useEditorStore.getState().colorId).toBe('ivory-silk')
    expect(useEditorStore.getState().overrides).toEqual([
      {
        meshName: 'collar',
        color: '#f4ead4',
        roughness: 0.18,
        metalness: 0.04,
        mapId: 'silk-shine',
      },
    ])
  })

  test('undoLast pops the last override', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'jacket' })
    useEditorStore.getState().selectMesh({ selectedMeshName: 'body' })
    useEditorStore.getState().applyFabric({
      fabricId: 'ink-cotton',
      colorId: 'ink-cotton',
    })
    useEditorStore.getState().applyFabric({
      fabricId: 'oxblood-leather',
      colorId: 'oxblood-leather',
    })
    useEditorStore.getState().undoLast()

    expect(useEditorStore.getState().overrides).toHaveLength(1)
    expect(useEditorStore.getState().overrides[0]?.mapId).toBe('cotton-weave')
  })

  test('loadDesign copies title, author, and overrides and clears stale fabric', () => {
    useEditorStore.getState().selectMesh({ selectedMeshName: 'collar' })
    useEditorStore.getState().applyFabric({
      fabricId: 'ivory-silk',
      colorId: 'ivory-silk',
    })

    const design = {
      ...createEmptyDesign({ id: 'look-1' }),
      title: 'Midnight Silk 04',
      author: 'Guest',
      garmentId: 'jacket' as const,
      overrides: [{ meshName: 'lining', color: '#6b1d2a' }],
    }

    useEditorStore.getState().loadDesign({ design })

    expect(useEditorStore.getState().title).toBe('Midnight Silk 04')
    expect(useEditorStore.getState().author).toBe('Guest')
    expect(useEditorStore.getState().overrides).toEqual(design.overrides)
    expect(useEditorStore.getState().overrides).not.toBe(design.overrides)
    expect(useEditorStore.getState().fabricId).toBeNull()
    expect(useEditorStore.getState().colorId).toBeNull()
    expect(useEditorStore.getState().selectedMeshName).toBe('body')
    expect(useEditorStore.getState().garmentId).toBe('jacket')
  })

  test('setGarmentId clears cloth when the form changes', () => {
    useEditorStore.getState().selectMesh({ selectedMeshName: 'body' })
    useEditorStore.getState().applyFabric({
      fabricId: 'ivory-silk',
      colorId: 'ivory-silk',
    })
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })

    // The tee stores the cloth a colourway is (writer W), and keeps its colour.
    expect(useEditorStore.getState().overrides).toHaveLength(1)
    expect(useEditorStore.getState().baseFabricId).toBe('silk')

    useEditorStore.getState().setGarmentId({ garmentId: 'slip' })

    expect(useEditorStore.getState().garmentId).toBe('slip')
    expect(useEditorStore.getState().selectedMeshName).toBe('body')
    expect(useEditorStore.getState().overrides).toEqual([])
    expect(useEditorStore.getState().fabricId).toBeNull()
    expect(useEditorStore.getState().baseFabricId).toBeNull()
    expect(useEditorStore.getState().colorId).toBeNull()
    expect(useEditorStore.getState().studioView).toBe('cloth')
  })

  test('setGarmentId returns the next form to cloth', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().setStudioView({ studioView: 'draw' })
    expect(useEditorStore.getState().studioView).toBe('draw')

    useEditorStore.getState().setGarmentId({ garmentId: 'gown' })

    expect(useEditorStore.getState().studioView).toBe('cloth')
  })

  test('loadDesign maps a live column look onto the gown', () => {
    useEditorStore.getState().loadDesign({
      design: {
        ...createEmptyDesign({ id: 'look-column' }),
        // Live board still writes column.
        garmentId: 'column' as never,
      },
    })

    expect(useEditorStore.getState().garmentId).toBe('gown')
  })

  test('ink undo and redo share the cloth stack', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().startStroke({
      panel: 'front',
      point: { x: 0.4, y: 0.5 },
    })
    useEditorStore.getState().appendStroke({ point: { x: 0.45, y: 0.5 } })
    useEditorStore.getState().endStroke()

    const paint = useEditorStore.getState().document.layers[0]
    expect(paint && paint.kind === 'paint' ? paint.strokes : []).toHaveLength(1)
    expect(useEditorStore.getState().undoCount).toBe(1)

    useEditorStore.getState().undoLast()
    const undone = useEditorStore.getState().document.layers[0]
    expect(undone && undone.kind === 'paint' ? undone.strokes : []).toHaveLength(
      0,
    )

    useEditorStore.getState().redoLast()
    const redone = useEditorStore.getState().document.layers[0]
    expect(redone && redone.kind === 'paint' ? redone.strokes : []).toHaveLength(
      1,
    )
  })

  test('publishLook keeps the design for later vote wiring', () => {
    useEditorStore.getState().publishLook({
      design: {
        title: 'Ivory Silk 01',
        author: 'Guest',
        thumbnailDataUrl: 'data:image/png;base64,abc',
        overrides: [{ meshName: 'collar', color: '#f4ead4' }],
        tags: ['ivory'],
        method: 'draw',
        challengeId: 'tee-night',
        avatarId: 'atelier-tall',
      },
    })

    expect(useEditorStore.getState().title).toBe('Ivory Silk 01')
    expect(useEditorStore.getState().lastPublished?.overrides).toEqual([
      { meshName: 'collar', color: '#f4ead4' },
    ])
    expect(useEditorStore.getState().lastPublished?.thumbnailDataUrl).toContain(
      'image/png',
    )
    expect(useEditorStore.getState().lastPublished?.tags).toEqual(['ivory'])
    expect(useEditorStore.getState().lastPublished?.method).toBe('draw')
    expect(useEditorStore.getState().lastPublished?.challengeId).toBe(
      'tee-night',
    )
    expect(useEditorStore.getState().lookSerial).toBe(2)
    expect(
      useEditorStore.getState().snapshots.some(
        (snapshot) => snapshot.title === 'Ivory Silk 01',
      ),
    ).toBe(true)
  })

  test('create step and avatar fields use named setters', () => {
    useEditorStore.getState().setCreateStep({ createStep: 'share' })
    useEditorStore.getState().setDesignTool({ designTool: 'text' })
    useEditorStore.getState().setPublishTags({ tags: ['night'] })
    useEditorStore.getState().setPublishMethod({ method: 'combined' })
    useEditorStore.getState().setChallengeId({ challengeId: 'tee-night' })
    useEditorStore.getState().setAvatarId({ avatarId: 'atelier-tall' })
    useEditorStore.getState().setCameraPreset({ cameraPreset: 'front' })
    useEditorStore.getState().setCapturingAngles({ capturingAngles: true })
    useEditorStore.getState().setAvatarMeasurements({
      measurements: { height: 185 },
    })

    const state = useEditorStore.getState()
    expect(state.createStep).toBe('share')
    expect(state.studioView).toBe('cloth')
    expect(state.designTool).toBe('text')
    expect(state.publishTags).toEqual(['night'])
    expect(state.publishMethod).toBe('combined')
    expect(state.challengeId).toBe('tee-night')
    expect(state.avatarId).toBe('atelier-tall')
    expect(state.cameraPreset).toBe('front')
    expect(state.capturingAngles).toBe(true)
    expect(state.avatarMeasurements.height).toBe(185)
  })

  test('the pattern picker follows the tee document through undo, redo and reopening', () => {
    const store = () => useEditorStore.getState()
    store().setGarmentId({ garmentId: 'tee' })
    store().setBasePattern({ patternId: 'stripe' })
    store().setBasePattern({ patternId: 'check' })
    store().undoLast()
    expect(store().basePatternId).toBe('stripe')
    store().redoLast()
    expect(store().basePatternId).toBe('check')

    const document = createEmptyCanonicalDocument()
    document.base = { kind: 'stripes', colors: ['#f4ead4', '#2b3a67'], period: 0.08, angle: 0 }
    store().loadCanonical({ document, cloud: { designId: 'd1', headSeq: 1, title: 'Reopened' } })
    expect(store().basePatternId).toBe('stripe')
  })

  test('setBasePattern undo restores the previous fill', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().setBasePattern({ patternId: 'stripe' })
    expect(
      useEditorStore
        .getState()
        .document.layers.some(
          (layer) => layer.kind === 'pattern' && layer.patternId === 'stripe',
        ),
    ).toBe(true)

    useEditorStore.getState().setBasePattern({ patternId: 'check' })
    const checkFills = useEditorStore
      .getState()
      .document.layers.filter((layer) => layer.id.startsWith('base-fill-'))
    expect(checkFills.length).toBe(4)
    expect(checkFills.every((layer) => layer.kind === 'pattern')).toBe(true)
    expect(
      checkFills.find((layer) => layer.id === 'base-fill-front'),
    ).toMatchObject({ patternId: 'check', panel: 'front' })

    useEditorStore.getState().undoLast()
    expect(
      useEditorStore
        .getState()
        .document.layers.find((layer) => layer.id === 'base-fill-front'),
    ).toMatchObject({ patternId: 'stripe' })
  })

  test('the publish step leaves try-on to the person', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().setAvatarId({ avatarId: null })
    useEditorStore.getState().setCreateStep({ createStep: 'share' })

    expect(useEditorStore.getState().avatarId).toBeNull()
  })

  test('paint panel can target each tee side', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })

    for (const paintPanel of ['front', 'back', 'left', 'right'] as const) {
      useEditorStore.getState().setPaintPanel({ paintPanel })
      expect(useEditorStore.getState().paintPanel).toBe(paintPanel)
    }
  })

  test('entered looks keep a morning on this house', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().rememberMorning({ title: 'Morning' })

    for (let index = 0; index < 6; index += 1) {
      useEditorStore.getState().rememberEnteredLook({
        title: `Look ${index}`,
        document: useEditorStore.getState().document,
        still: '/stills/look-house-ink.png',
        lookId: `look-${index}`,
      })
    }

    const snapshots = useEditorStore.getState().snapshots
    expect(snapshots.some((snapshot) => snapshot.title === 'Morning')).toBe(
      true,
    )
    expect(
      snapshots.filter((snapshot) => snapshot.kind === 'entered'),
    ).toHaveLength(4)
  })

  test('publishLook still finishes when the shelf will not keep a still', () => {
    const memory: Record<string, string> = {}
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem(key: string) {
          return memory[key] ?? null
        },
        setItem() {
          throw new Error('quota')
        },
        removeItem(key: string) {
          delete memory[key]
        },
        clear() {
          for (const key of Object.keys(memory)) {
            delete memory[key]
          }
        },
        key: () => null,
        length: 0,
      } satisfies Storage,
    })

    expect(() => {
      useEditorStore.getState().publishLook({
        design: {
          title: 'Silk 02',
          author: 'Guest',
          thumbnailDataUrl: `data:image/png;base64,${'a'.repeat(200)}`,
          overrides: [],
        },
      })
    }).not.toThrow()
    expect(useEditorStore.getState().title).toBe('Silk 02')
    expect(useEditorStore.getState().lastPublished?.title).toBe('Silk 02')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: undefined,
    })
  })

  test('switching garments shelves the ink and restore clears undo', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().startStroke({
      panel: 'front',
      point: { x: 0.4, y: 0.5 },
    })
    useEditorStore.getState().endStroke()
    useEditorStore.getState().rememberMorning({ title: 'Morning' })

    expect(useEditorStore.getState().undoCount).toBe(1)

    useEditorStore.getState().setGarmentId({ garmentId: 'gown' })
    const gownPaint = useEditorStore.getState().document.layers[0]
    expect(
      gownPaint && gownPaint.kind === 'paint' ? gownPaint.strokes : [],
    ).toHaveLength(0)

    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    const teePaint = useEditorStore.getState().document.layers[0]
    expect(
      teePaint && teePaint.kind === 'paint' ? teePaint.strokes : [],
    ).toHaveLength(1)

    const snapshot = useEditorStore.getState().snapshots[0]
    expect(snapshot).toBeTruthy()
    if (!snapshot) {
      return
    }

    useEditorStore.getState().restoreMorning({ snapshot })
    expect(useEditorStore.getState().undoCount).toBe(0)
    expect(useEditorStore.getState().redoCount).toBe(0)
  })

  test('a word can move and hide without flattening ink', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().addText({
      content: 'FLV',
      x: 0.5,
      y: 0.4,
    })

    const word = useEditorStore
      .getState()
      .document.layers.find((layer) => layer.kind === 'text')
    expect(word?.kind === 'text' ? word.content : null).toBe('FLV')
    if (!word) {
      return
    }

    useEditorStore.getState().startLayerEdit({
      edit: {
        layerId: word.id,
        x: 0.3,
        y: 0.55,
        scale: 0.2,
        rotation: 0,
      },
    })
    useEditorStore.getState().endLayerEdit()

    const moved = useEditorStore
      .getState()
      .document.layers.find((layer) => layer.id === word.id)
    expect(moved && moved.kind === 'text' ? moved.x : null).toBe(0.3)

    useEditorStore.getState().updateLayer({
      layerId: word.id,
      patch: { visible: false },
    })
    const hidden = useEditorStore
      .getState()
      .document.layers.find((layer) => layer.id === word.id)
    expect(hidden?.visible).toBe(false)

    useEditorStore.getState().removeLayer({ layerId: word.id })
    expect(
      useEditorStore
        .getState()
        .document.layers.some((layer) => layer.id === word.id),
    ).toBe(false)
  })

  test('selecting a word is not an undo', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().addText({
      content: 'FLV',
      x: 0.5,
      y: 0.4,
    })

    const word = useEditorStore
      .getState()
      .document.layers.find((layer) => layer.kind === 'text')
    expect(word).toBeTruthy()
    if (!word || word.kind !== 'text') {
      return
    }

    expect(useEditorStore.getState().undoCount).toBe(1)

    useEditorStore.getState().startLayerEdit({
      edit: {
        layerId: word.id,
        x: word.x,
        y: word.y,
        scale: word.scale,
        rotation: word.rotation,
      },
    })
    useEditorStore.getState().endLayerEdit()

    expect(useEditorStore.getState().undoCount).toBe(1)
    expect(useEditorStore.getState().activeLayerEdit).toBeNull()
    expect(useEditorStore.getState().selectedLayerId).toBe(word.id)
  })

  test('face and size do not write onto ink', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().startStroke({
      panel: 'front',
      point: { x: 0.4, y: 0.5 },
    })
    useEditorStore.getState().endStroke()

    const paint = useEditorStore.getState().document.layers[0]
    expect(paint?.kind).toBe('paint')
    if (!paint) {
      return
    }

    expect(useEditorStore.getState().undoCount).toBe(1)

    useEditorStore.getState().selectLayer({ selectedLayerId: paint.id })
    useEditorStore.getState().updateLayer({
      layerId: paint.id,
      patch: { face: 'sans', scale: 0.22 },
    })

    expect(useEditorStore.getState().undoCount).toBe(1)
    expect(useEditorStore.getState().document.layers[0]).toBe(paint)
  })

  test('undo clears a live layer edit', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().addText({
      content: 'FLV',
      x: 0.5,
      y: 0.4,
    })

    const word = useEditorStore
      .getState()
      .document.layers.find((layer) => layer.kind === 'text')
    if (!word || word.kind !== 'text') {
      return
    }

    useEditorStore.getState().startLayerEdit({
      edit: {
        layerId: word.id,
        x: 0.2,
        y: 0.2,
        scale: word.scale,
        rotation: word.rotation,
      },
    })
    useEditorStore.getState().undoLast()

    expect(useEditorStore.getState().activeLayerEdit).toBeNull()
    expect(useEditorStore.getState().activeStroke).toBeNull()
    expect(
      useEditorStore
        .getState()
        .document.layers.some((layer) => layer.kind === 'text'),
    ).toBe(false)
  })

  test('an empty type draft does not stamp a word', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().setTypeDraft({ typeDraft: '  ' })
    useEditorStore.getState().addText({
      content: useEditorStore.getState().typeDraft,
    })

    expect(
      useEditorStore
        .getState()
        .document.layers.some((layer) => layer.kind === 'text'),
    ).toBe(false)
    expect(useEditorStore.getState().undoCount).toBe(0)
    expect(useEditorStore.getState().typeDraft).toBe('  ')
  })

  test('a live eraser names the paint layer it will be committed to (#159)', () => {
    const store = useEditorStore.getState
    store().setGarmentId({ garmentId: 'tee' })
    store().startStroke({ panel: 'front', point: { x: 0.2, y: 0.2 } })
    store().endStroke()
    const painted = store().document.layers.find(
      (layer) => layer.kind === 'paint' && layer.strokes.some((stroke) => stroke.panel === 'front'),
    )

    store().setPaintTool({ paintTool: 'eraser' })
    store().startStroke({ panel: 'front', point: { x: 0.2, y: 0.2 } })
    const live = store().activeStroke

    expect(live?.tool).toBe('eraser')
    expect(liveStrokeLayerId({ stroke: live })).toBe(painted?.id)

    store().endStroke()
    const committed = store().document.layers.find((layer) => layer.id === painted?.id)
    expect(committed?.kind === 'paint' && committed.strokes.at(-1)?.tool).toBe('eraser')
    expect(liveStrokeLayerId({ stroke: null })).toBeUndefined()
  })

  test('clear ink is a single undo', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().startStroke({
      panel: 'front',
      point: { x: 0.2, y: 0.2 },
    })
    useEditorStore.getState().endStroke()
    useEditorStore.getState().startStroke({
      panel: 'front',
      point: { x: 0.8, y: 0.8 },
    })
    useEditorStore.getState().endStroke()
    useEditorStore.getState().clearInk()

    const paint = useEditorStore.getState().document.layers[0]
    expect(paint && paint.kind === 'paint' ? paint.strokes : []).toHaveLength(0)
    expect(useEditorStore.getState().undoCount).toBe(3)

    useEditorStore.getState().undoLast()
    const restored = useEditorStore.getState().document.layers[0]
    expect(
      restored && restored.kind === 'paint' ? restored.strokes : [],
    ).toHaveLength(2)
  })

  test('clear ink only touches the chosen panel and keeps words (#159)', () => {
    const store = useEditorStore.getState()
    store.setGarmentId({ garmentId: 'tee' })

    for (const panel of ['front', 'back'] as const) {
      useEditorStore.getState().startStroke({ panel, point: { x: 0.3, y: 0.3 } })
      useEditorStore.getState().endStroke()
    }
    useEditorStore.getState().addText({ content: 'KEEP', panel: 'front' })

    const strokesOn = (panel: string) =>
      useEditorStore
        .getState()
        .document.layers.flatMap((layer) => (layer.kind === 'paint' ? layer.strokes : []))
        .filter((stroke) => stroke.panel === panel).length

    useEditorStore.getState().clearInk({ panel: 'front' })

    expect(strokesOn('front')).toBe(0)
    expect(strokesOn('back')).toBe(1)
    expect(
      useEditorStore.getState().document.layers.some((layer) => layer.kind === 'text' && layer.content === 'KEEP'),
    ).toBe(true)

    useEditorStore.getState().undoLast()
    expect(strokesOn('front')).toBe(1)
  })

  test('the tee template is fixed: stamps and structure are concept-only', () => {
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().addText({
      content: 'HOUSE',
      x: 0.5,
      y: 0.42,
    })
    useEditorStore.getState().addPattern({ patternId: 'check' })
    useEditorStore.getState().setStructural({
      structural: { neck: 'v', hem: 'crop', sleeve: 'long' },
    })

    const word = useEditorStore
      .getState()
      .document.layers.find((layer) => layer.kind === 'text')
    const print = useEditorStore
      .getState()
      .document.layers.find((layer) => layer.kind === 'pattern')

    expect(word && word.kind === 'text' ? word.content : null).toBe('HOUSE')
    expect(print).toBeUndefined()
    expect(useEditorStore.getState().document.structural).toEqual({
      neck: 'crew',
      hem: 'long',
      sleeve: 'short',
    })
  })

  test('startStroke uses fill tool and paint params default', () => {
    const state = useEditorStore.getState()
    expect(state.paintOpacity).toBe(1)
    expect(state.paintHardness).toBe(0.7)

    state.setPaintTool({ paintTool: 'fill' })
    state.setPaintOpacity({ paintOpacity: 0.5 })
    state.setPaintHardness({ paintHardness: 0.2 })
    state.startStroke({
      panel: 'front',
      point: { x: 0.4, y: 0.5 },
    })

    expect(useEditorStore.getState().activeStroke?.tool).toBe('fill')
    expect(useEditorStore.getState().paintOpacity).toBe(0.5)
    expect(useEditorStore.getState().paintHardness).toBe(0.2)
  })

  test('duplicateLayer clones a graphic on the same panel', () => {
    useEditorStore.getState().addGraphic({
      src: '/graphics/cross-gothic.svg',
    })

    const original = useEditorStore
      .getState()
      .document.layers.find((layer) => layer.kind === 'graphic')

    expect(original?.kind).toBe('graphic')
    if (!original || original.kind !== 'graphic') {
      return
    }

    useEditorStore.getState().duplicateLayer({ layerId: original.id })

    const graphics = useEditorStore
      .getState()
      .document.layers.filter((layer) => layer.kind === 'graphic')

    expect(graphics).toHaveLength(2)
    expect(graphics[0]?.id).not.toBe(graphics[1]?.id)
    expect(graphics[1]?.kind === 'graphic' ? graphics[1].panel : null).toBe(
      original.panel,
    )
    expect(graphics[1]?.kind === 'graphic' ? graphics[1].src : null).toBe(
      original.src,
    )
  })

  test('picking a side in 2D turns the 3D view to it, once', () => {
    const store = useEditorStore.getState()
    store.showPanel({ panel: 'back' })
    expect(useEditorStore.getState()).toMatchObject({ paintPanel: 'back', cameraPreset: 'back' })

    // Turned by hand afterwards: drawing on the same side leaves the view alone.
    useEditorStore.getState().setCameraPreset({ cameraPreset: 'threeQuarter' })
    useEditorStore.getState().showPanel({ panel: 'back' })
    expect(useEditorStore.getState().cameraPreset).toBe('threeQuarter')

    // Camera presets are named by render panel, as the sides are.
    useEditorStore.getState().showPanel({ panel: 'left' })
    expect(useEditorStore.getState().cameraPreset).toBe('left')
  })
})

describe('setDesignTool on the Orbit view (client clip 2, 11 Dec)', () => {
  test('picking Draw while on Orbit turns the garment to the nearest fixed view', () => {
    noteNearestDrawView({ view: nearestPreset({ azimuth: 0.1 }) })
    useEditorStore.getState().setDesignTool({ designTool: 'graphics' })
    useEditorStore.getState().setCameraPreset({ cameraPreset: 'orbit' })
    useEditorStore.getState().setDesignTool({ designTool: 'draw' })
    expect(useEditorStore.getState().cameraPreset).toBe('front')
  })

  test('a fixed view is left as it is', () => {
    useEditorStore.getState().setDesignTool({ designTool: 'graphics' })
    useEditorStore.getState().setCameraPreset({ cameraPreset: 'back' })
    useEditorStore.getState().setDesignTool({ designTool: 'draw' })
    expect(useEditorStore.getState().cameraPreset).toBe('back')
  })

  test('other tools leave Orbit alone', () => {
    useEditorStore.getState().setCameraPreset({ cameraPreset: 'orbit' })
    useEditorStore.getState().setDesignTool({ designTool: 'text' })
    expect(useEditorStore.getState().cameraPreset).toBe('orbit')
  })
})
