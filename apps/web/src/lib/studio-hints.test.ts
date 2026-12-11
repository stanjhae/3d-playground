import { describe, expect, test } from 'vitest'

import {
  HINT_KEEP_CLEAR_SELECTOR,
  STUDIO_HINTS,
  allHintsHidden,
  hintsDoneBy,
  hintBoxesOverlap,
  hintPosition,
  nextHint,
  placeHint,
  readDismissedHints,
  writeDismissedHints,
} from './studio-hints'

describe('studio hints', () => {
  test('come one at a time, and only on their step', () => {
    expect(nextHint({ step: 'design', dismissed: [] })?.id).toBe('panels')
    expect(nextHint({ step: 'design', dismissed: ['panels'] })?.id).toBe('drawing')
    expect(nextHint({ step: 'share', dismissed: [] })?.id).toBe('publishing')
    expect(nextHint({ step: 'select', dismissed: [] })).toBeNull()
  })

  test('name sleeves only on a garment that has them (2 Dec audit: a gown)', () => {
    expect(nextHint({ step: 'design', dismissed: [] })?.text).toContain('Sleeves are named as worn')
    expect(nextHint({ step: 'design', dismissed: [], sleeves: true })?.text).toContain('Sleeves are named as worn')

    const sleeveless = nextHint({ step: 'design', dismissed: [], sleeves: false })
    expect(sleeveless).toMatchObject({ id: 'panels', title: 'Pick a side' })
    expect(sleeveless?.text).not.toMatch(/sleeve/i)

    for (const hint of STUDIO_HINTS) {
      const others = STUDIO_HINTS.filter((other) => other.id !== hint.id).map((other) => other.id)
      const shown = nextHint({ step: hint.steps[0], dismissed: others, sleeves: false })
      expect(shown?.id).toBe(hint.id)
      expect(shown?.text, hint.id).not.toMatch(/sleeve/i)
    }
  })

  test('a tool hint shows only while its tool is open, and the next one fits meanwhile', () => {
    expect(nextHint({ step: 'design', dismissed: ['panels'], tool: 'draw' })?.id).toBe('drawing')

    for (const tool of ['text', 'graphics', 'upload']) {
      expect(nextHint({ step: 'design', dismissed: ['panels'], tool })?.id).toBe('precise')
    }

    // Not dismissed, so it is back once Draw is opened.
    expect(nextHint({ step: 'design', dismissed: ['panels', 'precise'], tool: 'text' })?.id).toBe('saving')
    expect(nextHint({ step: 'design', dismissed: ['panels', 'precise'], tool: 'draw' })?.id).toBe('drawing')
  })

  test('stop when all are dismissed or hidden', () => {
    expect(nextHint({ step: 'design', dismissed: ['panels', 'drawing', 'precise', 'saving', 'commands'] })).toBeNull()
    expect(nextHint({ step: 'design', dismissed: allHintsHidden() })).toBeNull()
  })

  test('storage that fails or holds junk changes nothing', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readDismissedHints({ storage: throwing })).toEqual([])
    expect(() => writeDismissedHints({ storage: throwing, dismissed: ['panels'] })).not.toThrow()
    expect(readDismissedHints({ storage: { getItem: () => '{not json' } })).toEqual([])
    expect(readDismissedHints({ storage: { getItem: () => '{"a":1}' } })).toEqual([])
    expect(readDismissedHints({ storage: null })).toEqual([])
  })
})

describe('hint placement', () => {
  const viewport = { width: 1280, height: 800 }
  const card = { width: 288, height: 140 }

  test('goes below the control when there is room, pointing at it', () => {
    const anchor = { left: 100, top: 100, width: 40, height: 20 }
    const placed = placeHint({ anchor, card, viewport, keepClear: [] })
    expect(placed).toMatchObject({ side: 'below', left: 100, top: 130 })
    expect(placed!.arrow).toBe(20)
  })

  test('tries above, right and left before giving up', () => {
    const anchor = { left: 100, top: 700, width: 40, height: 20 }
    expect(placeHint({ anchor, card, viewport, keepClear: [] })?.side).toBe('above')

    const tall = { left: 100, top: 20, width: 200, height: 760 }
    expect(placeHint({ anchor: tall, card, viewport, keepClear: [] })?.side).toBe('right')
    expect(placeHint({ anchor: { ...tall, left: 980 }, card, viewport, keepClear: [] })?.side).toBe('left')
  })

  test('never covers the work; with no room it stays in the rail', () => {
    const anchor = { left: 100, top: 20, width: 200, height: 760 }
    const stage = { left: 300, top: 0, width: 980, height: 800 }
    const rail = { left: 0, top: 0, width: 100, height: 800 }
    expect(placeHint({ anchor, card, viewport, keepClear: [stage, rail] })).toBeNull()
  })

  test('stays on screen at phone width', () => {
    const phone = { width: 390, height: 844 }
    const anchor = { left: 300, top: 100, width: 80, height: 30 }
    const placed = hintPosition({ side: 'below', anchor, card: { width: 358, height: 140 }, viewport: phone })
    expect(placed.left).toBe(16)
    expect(placed.left + 358).toBeLessThanOrEqual(phone.width - 16)
    expect(placed.arrow).toBeLessThanOrEqual(358 - 14)
  })

  test('boxes that only touch do not overlap', () => {
    expect(hintBoxesOverlap({ left: 0, top: 0, width: 10, height: 10 }, { left: 10, top: 0, width: 10, height: 10 })).toBe(false)
    expect(hintBoxesOverlap({ left: 0, top: 0, width: 10, height: 10 }, { left: 9, top: 9, width: 10, height: 10 })).toBe(true)
  })

  test('a floating hint keeps clear of every control, such as the Pro tools switch', () => {
    const parts = HINT_KEEP_CLEAR_SELECTOR.split(',').map((part) => part.trim())
    for (const control of ['button', '[role="switch"]', 'a[href]', 'input']) {
      expect(parts).toContain(control)
    }
  })
})

describe('hintsDoneBy', () => {
  test('a bare design has learnt nothing yet', () => {
    expect(hintsDoneBy({ layers: [] })).toEqual([])
    // The empty ink layer a new design keeps is not a stroke.
    expect(hintsDoneBy({ layers: [{ kind: 'paint', strokes: [] }] })).toEqual([])
  })

  test('a stroke means a side was picked and drawn on', () => {
    expect(hintsDoneBy({ layers: [{ kind: 'paint', strokes: [{}] }] })).toEqual(['panels', 'drawing'])
  })

  test('a word or graphic means a side was picked and pieces added', () => {
    expect(hintsDoneBy({ layers: [{ kind: 'text' }] })).toEqual(['panels', 'precise'])
    expect(hintsDoneBy({ layers: [{ kind: 'graphic' }] })).toEqual(['panels', 'precise'])
  })

  test('a published design retires "Private until you publish" (beta audit, 10 Dec)', () => {
    expect(hintsDoneBy({ layers: [], published: true })).toEqual(['publishing'])
    expect(nextHint({ step: 'share', dismissed: [] })?.id).toBe('publishing')
    expect(nextHint({ step: 'share', dismissed: hintsDoneBy({ layers: [], published: true }) })).toBeNull()
  })

  test('so the next hint skips what the design already shows', () => {
    const learnt = hintsDoneBy({ layers: [{ kind: 'paint', strokes: [{}] }] })
    expect(nextHint({ step: 'design', dismissed: learnt })?.id).toBe('precise')
  })
})

describe('hints by input (client feedback, 11 Dec)', () => {
  test('on touch the Draw hint says one finger draws and two fingers turn', () => {
    const hint = nextHint({ step: 'design', dismissed: ['panels'], tool: 'draw', touch: true })
    expect(hint?.id).toBe('drawing')
    expect(hint?.text).toBe('One finger draws on a panel or on the garment. Two fingers turn the garment.')
  })

  test('with a mouse it keeps its words', () => {
    expect(nextHint({ step: 'design', dismissed: ['panels'], tool: 'draw' })?.text).toBe(
      'Draw on a panel or on the garment itself. Every change shows on it straight away.',
    )
  })

  test('on touch no hint mentions a key', () => {
    for (const hint of STUDIO_HINTS) {
      const text = nextHint({ step: hint.steps[0], dismissed: STUDIO_HINTS.filter((each) => each.id !== hint.id).map((each) => each.id), tool: 'tools' in hint ? hint.tools[0] : undefined, touch: true })?.text ?? ''
      expect(text).not.toMatch(/⌘|Ctrl|Shift|Alt\b|Delete key|press [A-Z]\b/)
    }
  })
})
