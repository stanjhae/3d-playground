import { describe, expect, test } from 'vitest'

import { createCrossFlameDemoDocument } from './cross-flame-demo'
import { addLandingStroke, removeLandingGraphic, stampLandingGraphic, updateLandingGraphicTransform } from './landing-demo'
import { landingDemoChanges, watchLandingDemo } from './landing-analytics'
import { setLandingWord } from './landing-demo'
import type { DesignDocument } from './design-document'

function graphicId(document: DesignDocument) {
  return document.layers.find((layer) => layer.kind === 'graphic')!.id
}

describe('landingDemoChanges', () => {
  const base = createCrossFlameDemoDocument()

  test('names each kind of change, never its content', () => {
    const stroked = addLandingStroke({ document: base, points: [{ x: 0.2, y: 0.2 }, { x: 0.4, y: 0.4 }], color: '#000', width: 0.05 })
    expect(landingDemoChanges({ previous: base, next: stroked })).toEqual(['drew'])

    const stamped = stampLandingGraphic({ document: base, src: '/graphics/logo-crown.svg' })
    expect(landingDemoChanges({ previous: base, next: stamped })).toEqual(['graphic_added'])

    const id = graphicId(base)
    expect(landingDemoChanges({ previous: base, next: updateLandingGraphicTransform({ document: base, layerId: id, x: 0.3 }) })).toEqual(['logo_moved'])
    expect(landingDemoChanges({ previous: base, next: updateLandingGraphicTransform({ document: base, layerId: id, scale: 0.5 }) })).toEqual([
      'logo_resized',
    ])
    expect(landingDemoChanges({ previous: base, next: removeLandingGraphic({ document: base, layerId: id }) })).toEqual(['logo_removed'])

    const worded = setLandingWord({ document: base, word: 'Hello', panel: 'front', color: '#111111' })
    expect(landingDemoChanges({ previous: base, next: worded })).toEqual(['word_typed'])
    expect(landingDemoChanges({ previous: worded, next: setLandingWord({ document: worded, word: 'Bye', panel: 'front', color: '#111111' }) })).toEqual([
      'word_typed',
    ])
    expect(landingDemoChanges({ previous: base, next: base })).toEqual([])
  })
})

describe('watchLandingDemo', () => {
  test('sends each action once per page load, and never the word', () => {
    const base = createCrossFlameDemoDocument()
    let state: { document: DesignDocument | null } = { document: null }
    const listeners = new Set<(next: typeof state, previous: typeof state) => void>()
    const store = {
      getState: () => state,
      subscribe: (listener: (next: typeof state, previous: typeof state) => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    }
    const set = (document: DesignDocument) => {
      const previous = state
      state = { document }
      for (const listener of listeners) listener(state, previous)
    }
    const sent: Array<{ name: string; properties?: Record<string, unknown> }> = []
    const stop = watchLandingDemo({ store, track: (event) => void sent.push(event), base: () => base })

    const id = graphicId(base)
    let document = updateLandingGraphicTransform({ document: base, layerId: id, x: 0.3 })
    set(document)
    document = updateLandingGraphicTransform({ document, layerId: id, x: 0.35 })
    set(document)
    document = setLandingWord({ document, word: 'Secret', panel: 'front', color: '#111111' })
    set(document)
    stop()
    set(stampLandingGraphic({ document, src: '/graphics/logo-crown.svg' }))

    expect(sent).toEqual([
      { name: 'landing_demo_used', properties: { action: 'logo_moved' } },
      { name: 'landing_demo_used', properties: { action: 'word_typed' } },
    ])
    expect(JSON.stringify(sent)).not.toContain('Secret')
  })
})
