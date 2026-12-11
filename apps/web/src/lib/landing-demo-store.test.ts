import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { addLandingStroke, stampLandingGraphic } from './landing-demo'
import { handOffLandingDesign, landingDemoDocument, useLandingDemoStore, visitorAdditions } from './landing-demo-store'
import { LANDING_HANDOFF_KEY } from './landing-handoff'

/**
 * The landing hands over only what the visitor added (beginner audit, 10
 * Dec, P0-1): the house art (the chest mark and the FLV word) stays on the landing.
 */
describe('what the landing hands over', () => {
  // Tests run in Node; give the module the Storage it would get in a tab.
  beforeEach(() => {
    const entries = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, String(value)),
      removeItem: (key: string) => void entries.delete(key),
      clear: () => entries.clear(),
    })
    useLandingDemoStore.setState({ document: null, touched: false })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('the untouched demo is nothing of the visitor’s', () => {
    expect(visitorAdditions({ document: landingDemoDocument() })).toBeNull()
  })

  test('a stroke and a dropped graphic go, the house art stays', () => {
    const drawn = addLandingStroke({
      document: landingDemoDocument(),
      points: [
        { x: 0.2, y: 0.3 },
        { x: 0.6, y: 0.5 },
      ],
      color: '#111111',
      width: 0.04,
    })
    const dropped = stampLandingGraphic({ document: drawn, src: '/graphics/logo-crown.svg', panel: 'back' })
    const added = visitorAdditions({ document: dropped })!
    const demoIds = new Set(landingDemoDocument().layers.map((layer) => layer.id))

    // The demo's own ink layer carries the stroke; none of its art comes along.
    expect(added.layers.some((layer) => layer.kind !== 'paint' && demoIds.has(layer.id))).toBe(false)
    expect(added.layers.filter((layer) => layer.kind === 'graphic')).toHaveLength(1)
    expect(added.layers.flatMap((layer) => (layer.kind === 'paint' ? layer.strokes : []))).toHaveLength(1)
  })

  test('moving or removing house art alone hands nothing over', () => {
    const [first, ...rest] = landingDemoDocument().layers
    const moved = { ...landingDemoDocument(), layers: [{ ...first!, x: 0.1 } as typeof first & object, ...rest.slice(1)] }

    expect(visitorAdditions({ document: moved })).toBeNull()
    useLandingDemoStore.getState().apply(() => moved)
    expect(handOffLandingDesign()).toBe(false)
    expect(sessionStorage.getItem(LANDING_HANDOFF_KEY)).toBeNull()
  })

  test('Start creating writes only the additions', () => {
    useLandingDemoStore.getState().apply((previous) => stampLandingGraphic({ document: previous, src: '/graphics/flame-rise.svg' }))

    expect(handOffLandingDesign()).toBe(true)
    const stored = JSON.parse(sessionStorage.getItem(LANDING_HANDOFF_KEY)!)
    expect(stored.document.layers.filter((layer: { kind: string }) => layer.kind === 'graphic')).toHaveLength(1)
    expect(stored.document.layers.some((layer: { kind: string; content?: string }) => layer.content === 'FLV')).toBe(false)
  })
})
