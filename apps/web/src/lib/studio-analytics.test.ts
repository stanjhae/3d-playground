import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  FRICTION,
  STUDIO_ACTION_EVENTS,
  createSketchRefusalReporter,
  installStudioAnalytics,
  isGarmentCanvas,
  patternEditAction,
} from './studio-analytics'

type State = Record<string, unknown>

function fakeStore(initial: State) {
  let state = initial
  const listeners = new Set<(next: State, previous: State) => void>()
  return {
    getState: () => state,
    setState: (partial: State) => {
      const previous = state
      state = { ...state, ...partial }
      for (const listener of listeners) listener(state, previous)
    },
    subscribe: (listener: (next: State, previous: State) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

function fakeClock() {
  let time = 0
  const timers = new Map<number, { at: number; callback: () => void }>()
  let next = 1
  return {
    now: () => time,
    setTimeout: (callback: () => void, ms: number) => {
      timers.set(next, { at: time + ms, callback })
      return next++
    },
    clearTimeout: (handle: unknown) => void timers.delete(handle as number),
    advance(ms: number) {
      time += ms
      for (const [id, timer] of [...timers]) {
        if (timer.at <= time) {
          timers.delete(id)
          timer.callback()
        }
      }
    },
  }
}

function setup() {
  const sent: Array<{ name: string; properties?: Record<string, unknown> }> = []
  const clock = fakeClock()
  const calls: string[] = []
  const ref: { store?: ReturnType<typeof fakeStore> } = {}
  const action = (name: string, edit = false) => (args?: Record<string, unknown>) => {
    const store = ref.store!
    calls.push(name)
    if (name === 'setCreateStep') store.setState({ createStep: args?.createStep })
    if (edit) store.setState({ document: {} })
  }
  const store = fakeStore({
    document: {},
    createStep: 'select',
    setGarmentId: action('setGarmentId'),
    setDesignTool: action('setDesignTool'),
    setCreateStep: action('setCreateStep'),
    addText: action('addText', true),
    undoLast: action('undoLast', true),
    applyBaseColor: action('applyBaseColor', true),
    setPaintColor: action('setPaintColor'),
    endLayerEdit: action('endLayerEdit'),
    setCameraPreset: action('setCameraPreset'),
  })
  ref.store = store
  const uninstall = installStudioAnalytics({ store, track: (event) => void sent.push(event), clock })
  const run = (name: string, args?: Record<string, unknown>) => (store.getState()[name] as (a?: unknown) => void)(args)
  return { sent, clock, calls, store, run, uninstall }
}

describe('studio events', () => {
  test('each action sends its event, then runs as before', () => {
    const { sent, calls, run } = setup()
    run('setGarmentId', { garmentId: 'tee' })
    run('addText', { content: 'Secret words', face: 'serif' })
    expect(calls).toEqual(['setGarmentId', 'addText'])
    expect(sent).toEqual([
      { name: 'garment_picked', properties: { garment: 'tee' } },
      { name: 'text_added', properties: undefined },
    ])
  })

  test('never sends a colour or the text itself', () => {
    const { sent, run } = setup()
    run('applyBaseColor', { color: '#ff0000' })
    run('setPaintColor', { paintColor: '#00ff00' })
    expect(JSON.stringify(sent)).not.toMatch(/#ff0000|#00ff00/)
    for (const spec of Object.values(STUDIO_ACTION_EVENTS)) {
      expect(JSON.stringify(spec.properties?.({ content: 'Secret', color: '#123456', title: 'Mine' }) ?? {})).toBe('{}')
    }
  })

  test('a step is not sent twice in a row, and a layer edit only when one was going on', () => {
    const { sent, run, store } = setup()
    run('setCreateStep', { createStep: 'color' })
    run('setCreateStep', { createStep: 'color' })
    run('setCreateStep', { createStep: 'design' })
    expect(sent.filter(({ name }) => name === 'step_viewed').map(({ properties }) => properties?.step)).toEqual(['color', 'design'])

    run('endLayerEdit')
    store.setState({ activeLayerEdit: { layerId: 'a' } })
    run('endLayerEdit')
    expect(sent.filter(({ name }) => name === 'layer_transformed')).toHaveLength(1)
  })

    test('busy actions are throttled', () => {
    const { sent, clock, run } = setup()
    run('setPaintColor', { paintColor: '#000' })
    run('setPaintColor', { paintColor: '#111' })
    clock.advance(2000)
    run('setPaintColor', { paintColor: '#222' })
    expect(sent.filter(({ name }) => name === 'paint_colour_changed')).toHaveLength(2)
  })

  test('uninstalling puts the original actions back', () => {
    const { store, uninstall } = setup()
    const wrapped = store.getState().addText
    uninstall()
    expect(store.getState().addText).not.toBe(wrapped)
  })
})

describe('friction signals', () => {
  test('three undos inside the window is one undo_burst', () => {
    const { sent, clock, run } = setup()
    run('undoLast')
    clock.advance(500)
    run('undoLast')
    clock.advance(500)
    run('undoLast')
    run('undoLast')
    expect(sent.filter(({ name }) => name === 'undo_burst')).toEqual([{ name: 'undo_burst', properties: { count: FRICTION.undoBurst } }])
  })

  test('slow undos are not a burst', () => {
    const { sent, clock, run } = setup()
    for (let i = 0; i < 4; i++) {
      run('undoLast')
      clock.advance(FRICTION.undoWindowMs)
    }
    expect(sent.some(({ name }) => name === 'undo_burst')).toBe(false)
  })

  test('a tool opened and left with nothing changed is abandoned', () => {
    const { sent, clock, run } = setup()
    run('setDesignTool', { designTool: 'graphics' })
    clock.advance(FRICTION.abandonMinMs)
    run('setDesignTool', { designTool: 'text' })
    run('addText', {})
    clock.advance(FRICTION.abandonMinMs)
    run('setCreateStep', { createStep: 'share' })
    expect(sent.filter(({ name }) => name === 'tool_abandoned')).toEqual([{ name: 'tool_abandoned', properties: { tool: 'graphics' } }])
  })

  test('a tool picked from another step is watched: the move to the design step comes just after', () => {
    // Seen in the browser (MVP pass, 8 Dec): Text from the Materials step
    // calls setDesignTool, then setCreateStep('design').
    const { sent, clock, run } = setup()
    run('setCreateStep', { createStep: 'color' })
    run('setDesignTool', { designTool: 'text' })
    run('setCreateStep', { createStep: 'design' })
    clock.advance(FRICTION.abandonMinMs)
    run('setCreateStep', { createStep: 'share' })
    expect(sent.filter(({ name }) => name === 'tool_abandoned')).toEqual([{ name: 'tool_abandoned', properties: { tool: 'text' } }])
  })

  test('the turns publishing makes to photograph each angle are not camera_preset', () => {
    const { sent, run, store } = setup()
    store.setState({ capturingAngles: true })
    run('setCameraPreset', { cameraPreset: 'front' })
    run('setCameraPreset', { cameraPreset: 'back' })
    store.setState({ capturingAngles: false })
    expect(sent.filter(({ name }) => name === 'camera_preset')).toEqual([])
    run('setCameraPreset', { cameraPreset: 'left' })
    expect(sent.filter(({ name }) => name === 'camera_preset')).toEqual([{ name: 'camera_preset', properties: { preset: 'left' } }])
  })

  test('a long idle on a step is sent once per step', () => {
    const { sent, clock, run } = setup()
    clock.advance(FRICTION.idleMs)
    clock.advance(FRICTION.idleMs)
    run('setCreateStep', { createStep: 'color' })
    clock.advance(FRICTION.idleMs)
    expect(sent.filter(({ name }) => name === 'step_idle')).toEqual([
      { name: 'step_idle', properties: { step: 'select', seconds: 60 } },
      { name: 'step_idle', properties: { step: 'color', seconds: 60 } },
    ])
  })
})

describe('friction from the 11 Dec client round', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('a word typed with Tap to place on, then left unplaced, is text_place_abandoned', () => {
    const { sent, store } = setup()
    store.setState({ designTool: 'text', paintTool: 'type', typeDraft: '' })
    store.setState({ typeDraft: 'Hello' })
    store.setState({ paintTool: 'brush' })
    expect(sent.filter(({ name }) => name === 'text_place_abandoned')).toEqual([{ name: 'text_place_abandoned', properties: undefined }])
    // The word itself never leaves.
    expect(JSON.stringify(sent)).not.toContain('Hello')
  })

  test('a word placed, or deleted on purpose, is not abandoned', () => {
    const { sent, store, run } = setup()
    store.setState({ designTool: 'text', paintTool: 'type', typeDraft: 'Hello' })
    run('addText', { content: 'Hello' })
    store.setState({ typeDraft: '' })
    store.setState({ typeDraft: 'Bye' })
    store.setState({ typeDraft: '' })
    store.setState({ designTool: 'draw', paintTool: 'brush' })
    expect(sent.some(({ name }) => name === 'text_place_abandoned')).toBe(false)
  })

  test('a word armed, placed, then a second one left on another tool counts once', () => {
    const { sent, store, run } = setup()
    store.setState({ designTool: 'text', paintTool: 'type', typeDraft: 'One' })
    run('addText', { content: 'One' })
    store.setState({ typeDraft: '' })
    store.setState({ typeDraft: 'Two' })
    store.setState({ designTool: 'graphics' })
    expect(sent.filter(({ name }) => name === 'text_place_abandoned')).toHaveLength(1)
  })

  test('a word left when the tab is hidden counts once, also after coming back and leaving it (review of #556)', () => {
    withWindow()
    const { sent, store } = setup()
    store.setState({ designTool: 'text', paintTool: 'type', typeDraft: 'Hello' })
    const hide = (hidden: boolean) => {
      Object.assign(document, { hidden })
      document.dispatchEvent(new Event('visibilitychange'))
    }
    hide(true)
    hide(false)
    // Back on the tab: anything at all changes, then the word is left on another tool.
    store.setState({ textFace: 'serif' })
    store.setState({ designTool: 'graphics' })
    expect(sent.filter(({ name }) => name === 'text_place_abandoned')).toHaveLength(1)

    // A new word, armed afresh and left, is a new one.
    store.setState({ designTool: 'text', paintTool: 'type', typeDraft: 'Again' })
    store.setState({ designTool: 'graphics' })
    expect(sent.filter(({ name }) => name === 'text_place_abandoned')).toHaveLength(2)
  })

  function withWindow() {
    class FakeElement {
      tagName: string
      attributes: Set<string>
      constructor(tagName: string, attributes: string[] = []) {
        this.tagName = tagName
        this.attributes = new Set(attributes)
      }
      hasAttribute(name: string) {
        return this.attributes.has(name)
      }
    }
    const win = new EventTarget()
    vi.stubGlobal('Element', FakeElement)
    vi.stubGlobal('window', win)
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }))
    const pointer = (type: string, target: unknown, x: number, pointerType = 'mouse') => {
      const event = Object.assign(new Event(type), { clientX: x, clientY: 0, pointerId: 1, pointerType })
      Object.defineProperty(event, 'target', { value: target })
      win.dispatchEvent(event)
    }
    return { FakeElement, pointer }
  }

  test('a mouse drag on the 3D garment with Draw on Orbit is draw_on_orbit, at most once per throttle', () => {
    const { FakeElement, pointer } = withWindow()
    const { sent, store, clock } = setup()
    const garment = new FakeElement('CANVAS', ['data-engine'])
    const side = new FakeElement('CANVAS')
    const drag = (target: unknown, pointerType = 'mouse') => {
      pointer('pointerdown', target, 0, pointerType)
      pointer('pointermove', target, FRICTION.orbitDragPx + 1, pointerType)
      pointer('pointerup', target, FRICTION.orbitDragPx + 1, pointerType)
    }
    const count = () => sent.filter(({ name }) => name === 'draw_on_orbit').length

    store.setState({ designTool: 'draw', cameraPreset: 'front' })
    drag(garment)
    expect(count()).toBe(0)

    store.setState({ cameraPreset: 'orbit' })
    drag(side)
    drag(garment, 'touch')
    pointer('pointerdown', garment, 0)
    pointer('pointerup', garment, 0)
    expect(count()).toBe(0)

    drag(garment)
    drag(garment)
    expect(count()).toBe(1)
    clock.advance(FRICTION.orbitThrottleMs)
    drag(garment)
    expect(count()).toBe(2)
  })

  test('a drag on the empty stage round the garment is not draw_on_orbit (review of #556)', () => {
    const { FakeElement, pointer } = withWindow()
    const { sent, store } = setup()
    // The canvas's cloth lookup: cloth only left of x = 100.
    const garment = Object.assign(new FakeElement('CANVAS', ['data-engine']), {
      flvPanelPointAt: (x: number) => (x < 100 ? { panel: 'front', x: 0.5, y: 0.5 } : null),
    })
    const drag = (from: number) => {
      pointer('pointerdown', garment, from)
      pointer('pointermove', garment, from + FRICTION.orbitDragPx + 1)
      pointer('pointerup', garment, from + FRICTION.orbitDragPx + 1)
    }
    const count = () => sent.filter(({ name }) => name === 'draw_on_orbit').length
    store.setState({ designTool: 'draw', cameraPreset: 'orbit' })
    drag(300)
    expect(count()).toBe(0)
    drag(10)
    expect(count()).toBe(1)
  })

  test('the 3D canvas is told from the flat sides by three.js’s own mark', () => {
    const { FakeElement } = withWindow()
    expect(isGarmentCanvas(new FakeElement('CANVAS', ['data-engine']) as unknown as EventTarget)).toBe(true)
    expect(isGarmentCanvas(new FakeElement('CANVAS') as unknown as EventTarget)).toBe(false)
    expect(isGarmentCanvas(new FakeElement('DIV', ['data-engine']) as unknown as EventTarget)).toBe(false)
  })

  test('a sketch refusal is sent once it settles, by code, once per reason', () => {
    const sent: Array<{ name: string; properties?: Record<string, unknown> }> = []
    const clock = fakeClock()
    const reporter = createSketchRefusalReporter({ track: (event) => void sent.push(event), clock })

    // Refusals that come and go while drawing aren't sent.
    reporter.show('too-few-points')
    clock.advance(500)
    reporter.show('crosses-itself')
    clock.advance(500)
    reporter.show(null)
    expect(sent).toEqual([])

    reporter.show('crosses-itself')
    clock.advance(FRICTION.refusalSettleMs)
    reporter.show(null)
    reporter.show('crosses-itself')
    clock.advance(FRICTION.refusalSettleMs)
    expect(sent).toEqual([{ name: 'sketch_refused', properties: { reason: 'crosses-itself' } }])
  })

  test('a slow outline is not reported while it is still being drawn (review of #556)', () => {
    const sent: Array<{ name: string; properties?: Record<string, unknown> }> = []
    const clock = fakeClock()
    const reporter = createSketchRefusalReporter({ track: (event) => void sent.push(event), clock })

    // One point every two seconds: the same refusal, but the drawing never stood still.
    for (let point = 0; point < 6; point += 1) {
      reporter.show('crosses-itself')
      clock.advance(FRICTION.refusalSettleMs - 500)
    }
    expect(sent).toEqual([])

    // Then the person stops to read it.
    clock.advance(500)
    expect(sent).toEqual([{ name: 'sketch_refused', properties: { reason: 'crosses-itself' } }])
  })

  test('too few points is only an outline not finished: sent if the drawing closes on it, never while it settles', () => {
    const sent: Array<{ name: string; properties?: Record<string, unknown> }> = []
    const clock = fakeClock()
    const reporter = createSketchRefusalReporter({ track: (event) => void sent.push(event), clock })
    reporter.show('too-few-points')
    clock.advance(FRICTION.refusalSettleMs * 4)
    expect(sent).toEqual([])
    reporter.close()
    expect(sent).toEqual([{ name: 'sketch_refused', properties: { reason: 'too-few-points' } }])
  })

  test('a refusal still showing when the drawing closes counts', () => {
    const sent: Array<{ name: string; properties?: Record<string, unknown> }> = []
    const clock = fakeClock()
    const reporter = createSketchRefusalReporter({ track: (event) => void sent.push(event), clock })
    reporter.show('too-narrow')
    reporter.close()
    clock.advance(FRICTION.refusalSettleMs)
    expect(sent).toEqual([{ name: 'sketch_refused', properties: { reason: 'too-narrow' } }])
  })
})

describe('patternEditAction', () => {
  test('names each edit without its label', () => {
    expect(patternEditAction({ what: 'Added point p7 on Front' })).toBe('point_added')
    expect(patternEditAction({ what: 'Removed cut-out 2 from Back' })).toBe('cutout_removed')
    expect(patternEditAction({ what: 'Added a circle cut-out, 2.0 by 2.0 cm, to Front' })).toBe('cutout_added')
    expect(patternEditAction({ what: 'Moved cut-out 1 on Front' })).toBe('cutout_moved')
    expect(patternEditAction({ what: 'Moved p3 on Front' })).toBe('point_moved')
    expect(patternEditAction({ what: 'Slit of 2.0 cm in seam s1' })).toBe('slit_opened')
    expect(patternEditAction({ what: 'Pattern set to cropped' })).toBe('preset')
    expect(patternEditAction({ what: 'Sleeve length +10 mm' })).toBe('quick_edit')
  })
})
