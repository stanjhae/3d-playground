import { describe, expect, test } from 'vitest'

import {
  HINT_KEEP_CLEAR_SELECTOR,
  STUDIO_HINTS,
  STUDIO_TOOL_IDS,
  STUDIO_TOOL_INTROS,
  allHintsHidden,
  designOrder,
  hintsDoneBy,
  hintBoxesOverlap,
  hintPosition,
  nextHint,
  nextStudioTool,
  nextToolLabel,
  placeHint,
  readDismissedHints,
  toolEmptyState,
  toolIsEmpty,
  writeDismissedHints,
} from './studio-hints'

const KEYS = /⌘|Ctrl|\bShift\b|\bAlt\b|\bEsc\b|\bEnter\b|[Aa]rrow keys|Delete key|press [A-Z]\b|[Cc]lick|[Mm]ouse|right button/

describe('the guided first run (12 Dec)', () => {
  test('Next walks every tool in the phone bar’s order, Upload included, ending at Publish (15 Dec)', () => {
    expect(designOrder({ trims: true })).toEqual(['garment', 'cloth', 'draw', 'text', 'graphics', 'upload', 'trims', 'publish'])
    expect(designOrder({ trims: false })).toEqual(['garment', 'cloth', 'draw', 'text', 'graphics', 'upload', 'publish'])
    // The bar's own order (`phoneBarEntries`), which is `STUDIO_TOOL_IDS`.
    expect(designOrder({ trims: true })).toEqual(STUDIO_TOOL_IDS)

    const walk = (trims: boolean) => {
      const seen: string[] = ['garment']

      for (let tool = nextStudioTool({ from: 'garment', trims }); tool; tool = nextStudioTool({ from: tool, trims })) {
        seen.push(tool)
      }

      return seen
    }

    expect(walk(true)).toEqual(designOrder({ trims: true }))
    expect(walk(false)).toEqual(designOrder({ trims: false }))
    expect(nextStudioTool({ from: 'publish', trims: true })).toBeNull()
  })

  test('Graphics goes on to Upload, and Upload to Pockets & buttons (or Publish without trims)', () => {
    expect(nextStudioTool({ from: 'graphics', trims: true })).toBe('upload')
    expect(nextStudioTool({ from: 'upload', trims: true })).toBe('trims')
    expect(nextStudioTool({ from: 'upload', trims: false })).toBe('publish')
    // Pockets & buttons opened with trims off (an old link) goes on as Upload does.
    expect(nextStudioTool({ from: 'trims', trims: false })).toBe('publish')
  })

  test('Upload says how to go on without a picture', () => {
    for (const touch of [true, false]) {
      const empty = toolEmptyState({ tool: 'upload', touch })
      expect(empty).toContain('Upload image')
      expect(empty).toContain('No picture to hand? Press Next')
    }
  })

  test('Next names the tool it opens, as the rail does', () => {
    expect(nextToolLabel({ to: 'cloth' })).toBe('Next: Colour & fabric')
    expect(nextToolLabel({ to: 'trims' })).toBe('Next: Pockets & buttons')
    expect(nextToolLabel({ to: 'publish' })).toBe('Next: Publish')
  })

  test('every tool says in one short line what it does', () => {
    for (const tool of STUDIO_TOOL_IDS) {
      const intro = STUDIO_TOOL_INTROS[tool]
      expect(intro, tool).toMatch(/^[A-Z].*\.$/)
      expect(intro.length, tool).toBeLessThanOrEqual(64)
      expect(intro, tool).not.toMatch(KEYS)
    }
  })

  test('a tool that adds things names the first action until one is on', () => {
    expect(toolEmptyState({ tool: 'text', touch: true })).toBe('No words yet. Type one in the box, then press Add text.')
    expect(toolEmptyState({ tool: 'draw', touch: true })).toContain('one finger')
    expect(toolEmptyState({ tool: 'graphics', touch: true })).toContain('Tap one')
    expect(toolEmptyState({ tool: 'graphics', touch: false })).toContain('Click one')
    expect(toolEmptyState({ tool: 'garment', touch: true })).toBeNull()
    expect(toolEmptyState({ tool: 'publish', touch: true })).toBeNull()

    for (const tool of STUDIO_TOOL_IDS) {
      expect(toolEmptyState({ tool, touch: true }) ?? '', tool).not.toMatch(KEYS)
    }
  })

  test('the empty state goes once something of its kind is on', () => {
    expect(toolIsEmpty({ tool: 'text', layers: [] })).toBe(true)
    expect(toolIsEmpty({ tool: 'text', layers: [{ kind: 'text' }] })).toBe(false)
    expect(toolIsEmpty({ tool: 'draw', layers: [{ kind: 'paint', strokes: [] }] })).toBe(true)
    expect(toolIsEmpty({ tool: 'draw', layers: [{ kind: 'paint', strokes: [{}] }] })).toBe(false)
    // A library graphic is not an upload, and an upload is not a library graphic.
    const library = { kind: 'graphic', src: '/graphics/rose.svg' }
    const upload = { kind: 'graphic', src: 'blob:abc' }
    expect(toolIsEmpty({ tool: 'graphics', layers: [library] })).toBe(false)
    expect(toolIsEmpty({ tool: 'upload', layers: [library] })).toBe(true)
    expect(toolIsEmpty({ tool: 'upload', layers: [upload] })).toBe(false)
    expect(toolIsEmpty({ tool: 'graphics', layers: [upload] })).toBe(true)
    expect(toolIsEmpty({ tool: 'trims', layers: [], trims: { pockets: [], buttons: [] } })).toBe(true)
    expect(toolIsEmpty({ tool: 'trims', layers: [], trims: { pockets: [{}] } })).toBe(false)
    expect(toolIsEmpty({ tool: 'trims', layers: [], trims: { pockets: [], buttons: [], fittings: [{}] } })).toBe(false)
    expect(toolIsEmpty({ tool: 'cloth', layers: [] })).toBe(false)
  })
})

describe('studio hints', () => {
  test('one short tip per tool, for the open tool only', () => {
    expect(STUDIO_HINTS.map((hint) => hint.id).sort()).toEqual([...STUDIO_TOOL_IDS].sort())

    for (const tool of STUDIO_TOOL_IDS) {
      expect(nextHint({ tool, dismissed: [] })?.id).toBe(tool)
    }

    for (const hint of STUDIO_HINTS) {
      for (const text of [hint.text, 'touchText' in hint ? hint.touchText : '', 'sleevelessText' in hint ? hint.sleevelessText : '']) {
        expect(text.length, hint.id).toBeLessThanOrEqual(110)
      }
    }
  })

  test('name sleeves only on a garment that has them (2 Dec audit: a gown)', () => {
    expect(nextHint({ tool: 'garment', dismissed: [] })?.text).toContain('Sleeves are named as worn')

    const sleeveless = nextHint({ tool: 'garment', dismissed: [], sleeves: false })
    expect(sleeveless).toMatchObject({ id: 'garment', title: 'Sides by name' })
    expect(sleeveless?.text).not.toMatch(/sleeve/i)

    for (const tool of STUDIO_TOOL_IDS) {
      expect(nextHint({ tool, dismissed: [], sleeves: false })?.text, tool).not.toMatch(/sleeve/i)
    }
  })

  test('stop when dismissed or all hidden', () => {
    expect(nextHint({ tool: 'draw', dismissed: ['draw'] })).toBeNull()
    expect(nextHint({ tool: 'text', dismissed: ['draw'] })?.id).toBe('text')
    expect(nextHint({ tool: 'text', dismissed: allHintsHidden() })).toBeNull()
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
    expect(() => writeDismissedHints({ storage: throwing, dismissed: ['draw'] })).not.toThrow()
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

describe('tips the design already shows', () => {
  test('a stroke retires the Draw tip', () => {
    expect(hintsDoneBy({ layers: [{ kind: 'paint', strokes: [{}] }] })).toEqual(['draw'])
    expect(hintsDoneBy({ layers: [{ kind: 'paint', strokes: [] }] })).toEqual([])
  })

  test('a published design retires "Private until you publish" (beta audit, 10 Dec)', () => {
    expect(hintsDoneBy({ layers: [], published: true })).toEqual(['publish'])
    expect(nextHint({ tool: 'publish', dismissed: [] })?.id).toBe('publish')
    expect(nextHint({ tool: 'publish', dismissed: hintsDoneBy({ layers: [], published: true }) })).toBeNull()
  })
})

describe('tips by input (client feedback, 11 Dec)', () => {
  test('on touch the Draw tip says one finger draws and two fingers turn', () => {
    expect(nextHint({ tool: 'draw', dismissed: [], touch: true })?.text).toBe('One finger draws on the garment. Two fingers turn it.')
  })

  test('with a mouse it keeps its words', () => {
    expect(nextHint({ tool: 'draw', dismissed: [] })?.text).toBe(
      'Draw on a flat side or on the garment itself. Every change shows on it straight away.',
    )
  })

  test('on touch no tip mentions a key or the mouse', () => {
    for (const tool of STUDIO_TOOL_IDS) {
      expect(nextHint({ tool, dismissed: [], touch: true })?.text ?? '', tool).not.toMatch(KEYS)
    }
  })
})
