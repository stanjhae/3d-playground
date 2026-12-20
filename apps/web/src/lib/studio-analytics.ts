import type { AnalyticsProperties } from './analytics.ts'

/**
 * Studio events and friction signals (docs/analytics.md). Every studio
 * action is a store action, so one wrapper names them all, instead of a
 * call in each button. Properties are catalogue ids and enums only (a
 * garment, a fabric, a step): never a colour, a word, an image or a title.
 */

type Track = (event: { name: string; properties?: AnalyticsProperties }) => void

type Args = Record<string, unknown> | undefined

type Spec = {
  name: string
  /** Picks catalogue ids or enums out of the action's argument. */
  properties?: (args: Args) => AnalyticsProperties
  /** At most one per this many ms (drags, sliders, strokes). */
  throttleMs?: number
  /** Not sent again while its properties are the same as last time (steps, views). */
  dedupe?: boolean
  /** Sent only when this holds for the state before the action runs. */
  when?: (state: Record<string, unknown>) => boolean
}

const pick =
  (from: string, to = from) =>
  (args: Args): AnalyticsProperties => {
    const value = args?.[from]
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? { [to]: value } : {}
  }

/** Store action → event. Anything not listed isn't sent. */
export const STUDIO_ACTION_EVENTS: Record<string, Spec> = {
  // Select
  setGarmentId: { name: 'garment_picked', properties: pick('garmentId', 'garment') },
  setNeck: { name: 'neck_picked', properties: pick('neck') },
  setShape: { name: 'shape_edited', throttleMs: 2000 },
  setStructural: { name: 'shape_edited', throttleMs: 2000 },
  setAvatarId: { name: 'avatar_picked' },
  setAvatarMeasurements: { name: 'avatar_measured', throttleMs: 2000 },
  // Colour, fabric and pattern
  applyFabric: { name: 'fabric_applied', properties: pick('fabricId', 'fabric') },
  setBaseFabric: { name: 'fabric_applied', properties: pick('fabricId', 'fabric') },
  applyBaseColor: { name: 'colour_applied', throttleMs: 1500 },
  setBasePattern: { name: 'pattern_picked', properties: pick('patternId', 'pattern') },
  setBaseFinish: { name: 'finish_picked', properties: pick('finishId', 'finish') },
  addSectionFill: { name: 'section_fill_added' },
  applyReadyPrint: { name: 'ready_print_applied', properties: pick('printId', 'pattern') },
  clearReadyPrints: { name: 'ready_print_cleared' },
  sizeReadyPrints: { name: 'ready_print_edited', throttleMs: 2000 },
  updateFill: { name: 'section_fill_edited', throttleMs: 2000 },
  setSurface: { name: 'surface_picked', properties: pick('surface') },
  // Design tools
  setDesignTool: { name: 'tool_opened', properties: pick('designTool', 'tool') },
  setPaintTool: { name: 'paint_tool_picked', properties: pick('paintTool', 'tool') },
  setPaintColor: { name: 'paint_colour_changed', throttleMs: 1500 },
  startStroke: { name: 'stroke_drawn', throttleMs: 5000 },
  clearInk: { name: 'ink_cleared' },
  addText: { name: 'text_added' },
  setTextFace: { name: 'text_face_picked', properties: pick('textFace', 'face') },
  addGraphic: { name: 'graphic_added' },
  addUploadedImage: { name: 'image_uploaded' },
  addPattern: { name: 'print_added' },
  // Layers
  updateLayer: { name: 'layer_edited', throttleMs: 2000 },
  endLayerEdit: { name: 'layer_transformed', throttleMs: 2000, when: (state) => Boolean(state.activeLayerEdit) },
  removeLayer: { name: 'layer_removed' },
  duplicateLayer: { name: 'layer_duplicated' },
  copyLayerToOpposite: { name: 'layer_mirrored' },
  copyLayers: { name: 'layer_copied' },
  pasteLayer: { name: 'layer_pasted' },
  moveLayer: { name: 'layer_reordered' },
  moveLayerTo: { name: 'layer_reordered' },
  moveLayerToPanel: { name: 'layer_moved_panel', properties: pick('panel') },
  setLayersVisible: { name: 'layer_visibility' },
  // History
  undoLast: { name: 'undo' },
  redoLast: { name: 'redo' },
  restoreMorning: { name: 'version_restored' },
  upgradeTemplate: { name: 'template_upgraded' },
  // Steps and views
  setCreateStep: { name: 'step_viewed', properties: pick('createStep', 'step'), dedupe: true },
  setStudioView: { name: 'view_changed', properties: pick('studioView', 'view'), dedupe: true },
  // Not while publishing photographs each angle: those turns are the studio's, not the person's.
  setCameraPreset: {
    name: 'camera_preset',
    properties: pick('cameraPreset', 'preset'),
    throttleMs: 1000,
    dedupe: true,
    when: (state) => !state.capturingAngles,
  },
  setMode: { name: 'mode_changed', properties: pick('mode', 'view'), dedupe: true },
  // Pattern
  enablePattern: { name: 'pattern_beta_enabled' },
  disablePattern: { name: 'pattern_beta_disabled' },
}

export const FRICTION = {
  /** This many undos inside `undoWindowMs` is one `undo_burst`. */
  undoBurst: 3,
  undoWindowMs: 4000,
  /** A tool left this long after opening, with nothing changed, is abandoned. */
  abandonMinMs: 1500,
  /** No input or change for this long on a step is one `step_idle`. */
  idleMs: 60_000,
  /** A press on the 3D garment that moves this far (px) is a drag, not a click. */
  orbitDragPx: 6,
  /** At most one `draw_on_orbit` per this many ms. */
  orbitThrottleMs: 10_000,
  /** A refusal shown this long, unchanged, is one `sketch_refused`: the person stopped to read it. */
  refusalSettleMs: 2500,
}

/** Draw on, the view on Orbit, nothing held: a mouse drag here turns the garment instead of drawing. */
export function drawsOnOrbit(state: Record<string, unknown>) {
  return state.designTool === 'draw' && state.cameraPreset === 'orbit' && !state.rotateView && !state.capturingAngles
}

/** The Text tool with Tap to place on and a word typed: the next tap on a side places it. */
export function textArmed(state: Record<string, unknown>) {
  return state.designTool === 'text' && state.paintTool === 'type' && typeof state.typeDraft === 'string' && state.typeDraft.trim().length > 0
}

/**
 * The 3D stage's canvas, told from the flat sides' drawing canvases: three.js
 * marks its own (`data-engine`). The flat sides never orbit, so only this one counts.
 */
export function isGarmentCanvas(target: EventTarget | null) {
  return typeof Element !== 'undefined' && target instanceof Element && target.tagName === 'CANVAS' && target.hasAttribute('data-engine')
}

/**
 * Whether a press on the 3D canvas landed on the garment's cloth, not the
 * empty stage round it (review of #556: draw_on_orbit counted drags on empty
 * canvas). The canvas carries the cloth lookup (`flvPanelPointAt`,
 * `ClothDropTarget`); without it, the press counts as before.
 */
export function pressOnCloth(event: { target: EventTarget | null; clientX: number; clientY: number }) {
  const probe = (event.target as { flvPanelPointAt?: (x: number, y: number) => unknown } | null)?.flvPanelPointAt
  return typeof probe !== 'function' || probe(event.clientX, event.clientY) != null
}

type StoreLike = {
  getState: () => Record<string, unknown>
  setState: (partial: Record<string, unknown>) => void
  subscribe: (listener: (state: Record<string, unknown>, previous: Record<string, unknown>) => void) => () => void
}

type Clock = {
  now: () => number
  setTimeout: (callback: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/**
 * Wraps the store's actions so each sends its event, and watches for
 * friction: undo bursts, a tool opened then left with nothing changed,
 * and a long idle on a step. Returns a function that puts it all back.
 */
export function installStudioAnalytics({
  store,
  track,
  clock = realClock,
  events = STUDIO_ACTION_EVENTS,
}: {
  store: StoreLike
  track: Track
  clock?: Clock
  events?: Record<string, Spec>
}) {
  const state = store.getState()
  const originals: Record<string, unknown> = {}
  const lastSent = new Map<string, number>()
  const lastProperties = new Map<string, string>()
  let undos: number[] = []
  let burstSent = false
  let openTool: { tool: string; at: number; changed: boolean } | null = null
  let idleTimer: unknown = null
  let idleSentFor: string | null = null
  // A word armed for Tap to place, and whether it (or any word) was placed since.
  let armed = textArmed(state)
  let placed = false
  // This arming's text_place_abandoned already went, when the page was hidden:
  // coming back to the same word and leaving it is not a second one (review of #556).
  let abandonSent = false
  let orbitPress: { x: number; y: number; pointerId: number } | null = null
  let orbitSentAt: number | null = null

  const send = (name: string, properties?: AnalyticsProperties) => track({ name, properties })

  const closeTool = () => {
    if (openTool && !openTool.changed && clock.now() - openTool.at >= FRICTION.abandonMinMs) {
      send('tool_abandoned', { tool: openTool.tool })
    }

    openTool = null
  }

  const step = () => {
    const value = store.getState().createStep
    return typeof value === 'string' ? value : null
  }

  const armIdle = () => {
    clock.clearTimeout(idleTimer)
    idleTimer = clock.setTimeout(() => {
      const current = step()

      if (current && idleSentFor !== current && !(typeof document !== 'undefined' && document.hidden)) {
        idleSentFor = current
        send('step_idle', { step: current, seconds: Math.round(FRICTION.idleMs / 1000) })
      }
    }, FRICTION.idleMs)
  }

  const onUndo = () => {
    const time = clock.now()
    undos = [...undos.filter((at) => time - at < FRICTION.undoWindowMs), time]

    if (undos.length >= FRICTION.undoBurst && !burstSent) {
      burstSent = true
      send('undo_burst', { count: undos.length })
    } else if (undos.length === 1) {
      burstSent = false
    }
  }

  const before: Record<string, (args: Args) => void> = {
    setDesignTool: (args) => {
      closeTool()
      const tool = args?.designTool

      if (typeof tool === 'string') {
        openTool = { tool, at: clock.now(), changed: false }
      }
    },
    setCreateStep: (args) => {
      // Tools live on the design step: picking one from another step moves
      // there just after, which mustn't end the tool's watch before it starts.
      if (args?.createStep !== 'design') {
        closeTool()
      }

      if (args?.createStep !== step()) {
        idleSentFor = null
      }
    },
    undoLast: onUndo,
    addText: () => {
      placed = true
    },
  }

  const wrapped: Record<string, unknown> = {}

  for (const [action, spec] of Object.entries(events)) {
    const original = state[action]

    if (typeof original !== 'function') {
      continue
    }

    originals[action] = original
    wrapped[action] = (...callArgs: unknown[]) => {
      const args = (callArgs[0] && typeof callArgs[0] === 'object' ? callArgs[0] : undefined) as Args

      try {
        const allowed = !spec.when || spec.when(store.getState())
        before[action]?.(args)
        const time = clock.now()
        const previous = lastSent.get(spec.name)
        const properties = spec.properties?.(args)
        const key = JSON.stringify(properties ?? {})
        const repeat = spec.dedupe && lastProperties.get(spec.name) === key

        if (allowed && !repeat && (!spec.throttleMs || previous === undefined || time - previous >= spec.throttleMs)) {
          lastSent.set(spec.name, time)
          lastProperties.set(spec.name, key)
          send(spec.name, properties)
        }
      } catch {
        // Analytics never stops an edit.
      }

      return (original as (...a: unknown[]) => unknown)(...callArgs)
    }
  }

  store.setState(wrapped)

  /** The armed word was let go: switched off Tap to place, another tool or step, or the page hidden, still unplaced. */
  const leaveArmed = (next: Record<string, unknown> | null) => {
    const wordLeft = next === null || (typeof next.typeDraft === 'string' && next.typeDraft.trim().length > 0)

    if (armed && !placed && wordLeft && !abandonSent) {
      send('text_place_abandoned')
    }

    armed = false
    abandonSent = false
  }

  const unsubscribe = store.subscribe((next, previous) => {
    if (next.document !== previous.document && openTool) {
      openTool.changed = true
    }

    const nowArmed = textArmed(next)

    if (nowArmed && !armed) {
      armed = true
      placed = false
      abandonSent = false
    } else if (!nowArmed && armed) {
      leaveArmed(next)
    }

    armIdle()
  })

  const onInput = () => armIdle()
  const onPointerDown = (event: PointerEvent) => {
    onInput()
    orbitPress =
      event.pointerType !== 'touch' && isGarmentCanvas(event.target) && drawsOnOrbit(store.getState()) && pressOnCloth(event)
        ? { x: event.clientX, y: event.clientY, pointerId: event.pointerId }
        : null
  }
  const onPointerMove = (event: PointerEvent) => {
    if (!orbitPress || event.pointerId !== orbitPress.pointerId) {
      return
    }

    if (Math.hypot(event.clientX - orbitPress.x, event.clientY - orbitPress.y) >= FRICTION.orbitDragPx) {
      orbitPress = null
      const time = clock.now()

      if (orbitSentAt === null || time - orbitSentAt >= FRICTION.orbitThrottleMs) {
        orbitSentAt = time
        send('draw_on_orbit')
      }
    }
  }
  const onPointerUp = () => {
    orbitPress = null
  }
  const onHide = () => {
    if (typeof document !== 'undefined' && document.hidden) {
      closeTool()

      // The last chance to send it (the tab may never come back), but the
      // word stays armed: coming back and leaving it later is the same one.
      if (armed && !placed && !abandonSent) {
        send('text_place_abandoned')
        abandonSent = true
      }
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true })
    window.addEventListener('pointermove', onPointerMove, { passive: true, capture: true })
    window.addEventListener('pointerup', onPointerUp, { passive: true, capture: true })
    window.addEventListener('pointercancel', onPointerUp, { passive: true, capture: true })
    window.addEventListener('keydown', onInput, { passive: true })
    document.addEventListener('visibilitychange', onHide)
  }

  armIdle()

  return () => {
    closeTool()
    unsubscribe()
    clock.clearTimeout(idleTimer)
    store.setState(originals)

    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', onPointerDown, { capture: true })
      window.removeEventListener('pointermove', onPointerMove, { capture: true })
      window.removeEventListener('pointerup', onPointerUp, { capture: true })
      window.removeEventListener('pointercancel', onPointerUp, { capture: true })
      window.removeEventListener('keydown', onInput)
      document.removeEventListener('visibilitychange', onHide)
    }
  }
}

/**
 * Refusals that only say the outline is not finished yet (`interpret.ts`
 * refuses fewer than four points from the first): every outline passes
 * through them while it is drawn, so they are sent only if the drawing
 * closes on one, never while it settles (review of #556).
 */
const UNFINISHED_REFUSALS: ReadonlySet<string> = new Set(['too-few-points'])

/**
 * `sketch_refused` for Draw a garment: the outline is read again as it is
 * drawn, so a refusal comes and goes with each point. One is sent when the
 * drawing has stood still for `refusalSettleMs` with it showing (the person
 * stopped to read it), or it is still showing when the drawing closes; once
 * per reason per opening. Every edit starts the wait again, so a slow
 * outline is never reported mid-stroke. Only the refusal's code is sent,
 * never its message or the sketch.
 */
export function createSketchRefusalReporter({ track, clock = realClock }: { track: Track; clock?: Clock }) {
  const sent = new Set<string>()
  let shown: string | null = null
  let timer: unknown = null

  const report = () => {
    if (shown && !sent.has(shown)) {
      sent.add(shown)
      track({ name: 'sketch_refused', properties: { reason: shown } })
    }
  }

  return {
    /**
     * The sketch changed: the refusal now on screen, by code, or null when
     * the sketch reads. Called on every edit, even when the refusal is the
     * same, so the wait starts again.
     */
    show(code: string | null) {
      clock.clearTimeout(timer)
      timer = null
      shown = code

      if (code && !sent.has(code) && !UNFINISHED_REFUSALS.has(code)) {
        timer = clock.setTimeout(report, FRICTION.refusalSettleMs)
      }
    },
    /** The drawing closed: a refusal still showing counts. */
    close() {
      clock.clearTimeout(timer)
      report()
      shown = null
    },
  }
}

/** Pattern edits, by kind: the editor's own label never leaves. */
export function patternEditAction({ what }: { what: string }) {
  const rules: Array<[RegExp, string]> = [
    [/^Added point/, 'point_added'],
    [/^Removed point/, 'point_removed'],
    [/^Nudged/, 'point_nudged'],
    [/^Moved cut-out/, 'cutout_moved'],
    [/^Moved /, 'point_moved'],
    [/^Removed cut-out/, 'cutout_removed'],
    [/cut-out|^Added a /i, 'cutout_added'],
    [/^Closed the slit/, 'slit_closed'],
    [/^Slit of/, 'slit_opened'],
    [/^Pattern reset/, 'reset'],
    [/^Pattern set to/, 'preset'],
    [/^Applied the AI suggestion/, 'ai_applied'],
    [/^Imported \d+ pieces/, 'pattern_imported'],
  ]

  return rules.find(([pattern]) => pattern.test(what))?.[1] ?? 'quick_edit'
}

/**
 * Error messages shown to people (`role="alert"`, the site's error
 * notices) as `error_shown` with the route only, never the message: a
 * spike on one route is a place people struggle.
 */
export function watchErrorMessages({
  track,
  root = typeof document === 'undefined' ? null : document.body,
  route = () => (typeof location === 'undefined' ? '/' : location.pathname),
}: {
  track: Track
  root?: Element | null
  route?: () => string
}) {
  if (!root || typeof MutationObserver === 'undefined') {
    return () => {}
  }

  const shown = new WeakMap<Element, string>()

  const check = () => {
    for (const element of root.querySelectorAll('[role="alert"]')) {
      const text = element.textContent?.trim() ?? ''

      if (text && shown.get(element) !== text) {
        shown.set(element, text)
        track({ name: 'error_shown', properties: { route: route() } })
      } else if (!text) {
        shown.delete(element)
      }
    }
  }

  const observer = new MutationObserver(check)
  observer.observe(root, { childList: true, subtree: true, characterData: true })
  check()
  return () => observer.disconnect()
}
