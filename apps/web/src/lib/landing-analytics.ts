import type { AnalyticsProperties } from './analytics.ts'
import type { DesignDocument } from './design-document.ts'

/**
 * The landing demo's events (docs/analytics.md, `LANDING_EVENTS`): what a
 * visitor did with the tee, read from the demo's document, so the hero, the
 * 3D tee and the dock need no call each. Never the word typed, a colour or
 * a position: only which kind of thing happened.
 */

type Track = (event: { name: string; properties?: AnalyticsProperties }) => void

export const LANDING_DEMO_ACTIONS = ['drew', 'graphic_added', 'logo_moved', 'logo_resized', 'logo_removed', 'word_typed'] as const

export type LandingDemoAction = (typeof LANDING_DEMO_ACTIONS)[number]

/** Where a Start creating on the landing sits. */
export type LandingCtaSource = 'hero' | 'strip' | 'final' | 'header' | 'footer' | 'showcase'

function strokeCount(document: DesignDocument) {
  return document.layers.reduce((sum, layer) => sum + (layer.kind === 'paint' ? layer.strokes.length : 0), 0)
}

/** What changed between two versions of the demo's design, as landing actions. */
export function landingDemoChanges({ previous, next }: { previous: DesignDocument; next: DesignDocument }): LandingDemoAction[] {
  const actions = new Set<LandingDemoAction>()
  const before = new Map(previous.layers.map((layer) => [layer.id, layer]))
  const after = new Set(next.layers.map((layer) => layer.id))

  if (strokeCount(next) > strokeCount(previous)) {
    actions.add('drew')
  }

  for (const layer of next.layers) {
    const old = before.get(layer.id)

    if (layer.kind === 'text') {
      if (!old || (old.kind === 'text' && old.content !== layer.content)) {
        actions.add('word_typed')
      }
    } else if (layer.kind === 'graphic') {
      if (!old) {
        actions.add('graphic_added')
      } else if (old.kind === 'graphic') {
        if (old.x !== layer.x || old.y !== layer.y) actions.add('logo_moved')
        if (old.scale !== layer.scale) actions.add('logo_resized')
      }
    }
  }

  for (const layer of previous.layers) {
    if (layer.kind === 'graphic' && !after.has(layer.id)) {
      actions.add('logo_removed')
    }
  }

  return LANDING_DEMO_ACTIONS.filter((action) => actions.has(action))
}

type DemoStore = {
  getState: () => { document: DesignDocument | null }
  subscribe: (listener: (state: { document: DesignDocument | null }, previous: { document: DesignDocument | null }) => void) => () => void
}

/**
 * Sends `landing_demo_used` once per action per page load: a logo dragged
 * across the tee is one `logo_moved`, not a hundred. `base` is the untouched
 * demo, which the first change is measured against.
 */
export function watchLandingDemo({ store, track, base }: { store: DemoStore; track: Track; base: () => DesignDocument }) {
  const sent = new Set<LandingDemoAction>()

  return store.subscribe((state, previous) => {
    if (!state.document || state.document === previous.document || sent.size === LANDING_DEMO_ACTIONS.length) {
      return
    }

    try {
      for (const action of landingDemoChanges({ previous: previous.document ?? base(), next: state.document })) {
        if (!sent.has(action)) {
          sent.add(action)
          track({ name: 'landing_demo_used', properties: { action } })
        }
      }
    } catch {
      // Analytics never stops the demo.
    }
  })
}
