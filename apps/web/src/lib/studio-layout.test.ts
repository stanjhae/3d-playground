import { afterEach, describe, expect, test, vi } from 'vitest'

import { RAIL_ENTRIES, barOverflow, phoneBarEntries, scrollToShow } from '../components/editor/StudioRail'
import { STUDIO_LAYOUT } from './studio-flags'
import { flatSidesRoomy, readFlatSides } from './studio-mode'
import { studioWideQuery, studioWideSnapshot } from './viewport'

/**
 * The studio layout of the client feedback round (11 Dec, Phase 3): the
 * phone bar in design order, and the wide layout from 768 px.
 */

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubWidth(width: number) {
  vi.stubGlobal('window', {
    matchMedia: (query: string) => {
      const min = /min-width: (\d+)px/.exec(query)
      return { matches: min ? width >= Number(min[1]) : false, addEventListener() {}, removeEventListener() {} }
    },
  })
}

describe('the 11 Dec layout flag', () => {
  test('is on unless VITE_FLP_STUDIO_LAYOUT=false', () => {
    expect(STUDIO_LAYOUT).toBe(true)
  })
})

describe('the phone bar', () => {
  const ALL = { patterns: true, sketch: true, trims: true }

  test('holds every entry in the step bar’s order (17 Dec), the same on phone and desktop', () => {
    expect(phoneBarEntries({ flags: ALL }).map((entry) => entry.label)).toEqual([
      'Garment',
      'Colour & fabric',
      'Patterns',
      'Draw',
      'Text',
      'Graphics',
      'Upload',
      'Edit sketch',
      'Sewing pattern & pockets',
      'Publish',
    ])
    // Its own short words under the icons.
    expect(phoneBarEntries({ flags: ALL }).map((entry) => entry.barLabel ?? entry.label)).toEqual([
      'Garment',
      'Colour',
      'Patterns',
      'Draw',
      'Text',
      'Graphics',
      'Upload',
      'Sketch',
      'Sewing',
      'Publish',
    ])
    // The same list as the desktop rail.
    expect(phoneBarEntries().map((entry) => entry.id)).toEqual(RAIL_ENTRIES.map((entry) => entry.id))
  })

  test('leaves out what the build has off', () => {
    expect(phoneBarEntries({ flags: { patterns: false, sketch: false, trims: false } }).map((entry) => entry.id)).toEqual([
      'garment',
      'cloth',
      'draw',
      'text',
      'graphics',
      'upload',
      'publish',
    ])
  })

  test('has every entry the side rail has, so nothing is left under More', () => {
    const bar = phoneBarEntries({ flags: ALL }).map((entry) => entry.id)
    for (const entry of RAIL_ENTRIES) {
      expect(bar).toContain(entry.id)
    }
  })

  test('the design tools sit together, so they stay one radio group', () => {
    const tools = phoneBarEntries({ flags: ALL }).map((entry) => Boolean(entry.tool))
    const first = tools.indexOf(true)
    const last = tools.lastIndexOf(true)
    expect(tools.slice(first, last + 1).every(Boolean)).toBe(true)
  })

  test('says which side has more out of sight', () => {
    expect(barOverflow({ scrollLeft: 0, clientWidth: 320, scrollWidth: 500 })).toEqual({ before: false, after: true })
    expect(barOverflow({ scrollLeft: 90, clientWidth: 320, scrollWidth: 500 })).toEqual({ before: true, after: true })
    expect(barOverflow({ scrollLeft: 180, clientWidth: 320, scrollWidth: 500 })).toEqual({ before: true, after: false })
    // Everything fits (a wider phone): no cue at all.
    expect(barOverflow({ scrollLeft: 0, clientWidth: 500, scrollWidth: 500 })).toEqual({ before: false, after: false })
  })

  test('scrolls the current entry into view with a little of its neighbour, and leaves one in view alone', () => {
    // Publish at the far end, out of sight to the right.
    expect(scrollToShow({ scrollLeft: 0, clientWidth: 320, left: 448, width: 60 })).toBe(448 + 60 + 24 - 320)
    // Garment, out of sight to the left.
    expect(scrollToShow({ scrollLeft: 180, clientWidth: 320, left: 0, width: 60 })).toBe(0)
    expect(scrollToShow({ scrollLeft: 180, clientWidth: 320, left: 150, width: 60 })).toBe(150 - 24)
    // Already in view.
    expect(scrollToShow({ scrollLeft: 0, clientWidth: 320, left: 128, width: 60 })).toBe(0)
  })
})

describe('the wide layout', () => {
  test('starts at 768 px with the 11 Dec layout, at 1024 px without', () => {
    expect(studioWideQuery()).toBe('(min-width: 768px)')
    expect(studioWideQuery({ layout: false })).toBe('(min-width: 1024px)')
  })

  test.each([
    [360, false],
    [392, false],
    [767, false],
    // A tablet in portrait, a phone on its side.
    [768, true],
    [850, true],
    [834, true],
    [1280, true],
  ])('at %i px wide: %s', (width, wide) => {
    stubWidth(width)
    expect(studioWideSnapshot()).toBe(wide)
  })

  test('is never wide before hydration', () => {
    vi.stubGlobal('window', undefined)
    expect(studioWideSnapshot()).toBe(false)
  })
})

describe('flat sides by default', () => {
  const storage = (value: string | null) => ({ getItem: () => value, setItem() {} })

  test('a choice made on this device stands, whatever the width', () => {
    expect(readFlatSides({ storage: storage('on'), roomy: false })).toBe(true)
    expect(readFlatSides({ storage: storage('off'), roomy: true })).toBe(false)
  })

  test('never chosen, they show only where there is room', () => {
    expect(readFlatSides({ storage: storage(null), roomy: true })).toBe(true)
    expect(readFlatSides({ storage: storage(null), roomy: false })).toBe(false)
  })

  test('there is room from xl (1280 px) with the 11 Dec layout, and always without it', () => {
    stubWidth(1024)
    expect(flatSidesRoomy()).toBe(false)
    expect(flatSidesRoomy({ layout: false })).toBe(true)
    stubWidth(1280)
    expect(flatSidesRoomy()).toBe(true)
  })
})
