import { describe, expect, test } from 'vitest'

import { HOODIE_V2 } from './templates/hoodie-v2'
import { STILL_EXTRAS, stillExtrasOf, stillFrontBox, storedRenderSrc, teeOutlinePoints, teeStillScale, thumbnailKey } from './design-thumbnail'
import { FRONT_OUTLINES } from './front-outlines.gen'
import type { DesignSummary } from './flp-api/client'
import {
  DEFAULT_STUDIO_VIEW,
  DESIGN_LIMIT,
  copyTitle,
  designLimitNote,
  emptyListMessage,
  garmentsInList,
  isUntitled,
  readStudioSort,
  readStudioView,
  summaryGarment,
  visibleDesigns,
  writeStudioSort,
  writeStudioView,
} from './my-studio-list'

const design = (title: string, updatedAt: string): DesignSummary => ({
  id: title,
  title,
  visibility: 'private',
  headSeq: 1,
  updatedAt,
})

const DESIGNS = [
  design('crest tee', '2026-11-03T10:00:00.000Z'),
  design('Café run 10', '2026-11-05T10:00:00.000Z'),
  design('Café run 9', '2026-11-01T10:00:00.000Z'),
  design('Alpha', '2026-11-02T10:00:00.000Z'),
]

describe('My Studio list', () => {
  test('recent puts the last edited first', () => {
    expect(visibleDesigns({ designs: DESIGNS, query: '', sort: 'recent' }).map((each) => each.title)).toEqual([
      'Café run 10',
      'crest tee',
      'Alpha',
      'Café run 9',
    ])
  })

  test('name ignores case and orders numbers as numbers', () => {
    expect(visibleDesigns({ designs: DESIGNS, query: '', sort: 'name' }).map((each) => each.title)).toEqual([
      'Alpha',
      'Café run 9',
      'Café run 10',
      'crest tee',
    ])
  })

  test('search matches every word, in any case and without accents', () => {
    expect(visibleDesigns({ designs: DESIGNS, query: '  CAFE   10 ', sort: 'recent' }).map((each) => each.title)).toEqual([
      'Café run 10',
    ])
    expect(visibleDesigns({ designs: DESIGNS, query: 'zebra', sort: 'recent' })).toEqual([])
  })

  test('a copy is named after its original, inside the limit', () => {
    expect(copyTitle({ title: 'Crest tee' })).toBe('Crest tee copy')
    expect(copyTitle({ title: 'x'.repeat(80) })).toHaveLength(80)
    expect(copyTitle({ title: '   ' })).toBe('Untitled tee copy')
    expect(copyTitle({ title: '', garmentId: 'hoodie' })).toBe('Untitled hoodie copy')
  })

  test('the sort is remembered, and junk or failing storage gives recent', () => {
    const stored = new Map<string, string>()
    const storage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) }
    writeStudioSort({ storage, sort: 'name' })
    expect(readStudioSort({ storage })).toBe('name')
    expect(readStudioSort({ storage: { getItem: () => 'oldest' } })).toBe('recent')
    expect(
      readStudioSort({
        storage: {
          getItem: () => {
            throw new Error('blocked')
          },
        },
      }),
    ).toBe('recent')
  })
})

describe('the design limit note', () => {
  test('silent well below the limit, counts down near it, and says what to do at it', () => {
    expect(DESIGN_LIMIT).toBe(20)
    expect(designLimitNote({ count: 0 })).toBeNull()
    expect(designLimitNote({ count: 16 })).toBeNull()
    expect(designLimitNote({ count: 17 })).toEqual({ full: false, text: '17 of 20 designs: room for 3 more.' })
    expect(designLimitNote({ count: 19 })?.text).toBe('19 of 20 designs: room for 1 more.')
    expect(designLimitNote({ count: 20 })).toEqual({
      full: true,
      // The server's own refusal, word for word (limits.spec.ts).
      text: 'You have 20 designs, the most an account can keep. Delete one to create another.',
    })
  })
})

describe('My Studio filters', () => {
  const hoodie = { id: 'hoodie', version: 1 }
  const list: DesignSummary[] = [
    { ...design('Old tee', '2026-11-09T10:00:00.000Z'), createdAt: '2026-10-01T10:00:00.000Z', template: { id: 'tee-crew-short', version: 7 } },
    {
      ...design('New hoodie', '2026-11-02T10:00:00.000Z'),
      createdAt: '2026-11-01T10:00:00.000Z',
      template: hoodie,
      visibility: 'published',
    },
    { ...design('Blank', '2026-11-05T10:00:00.000Z'), template: null },
  ]
  const titles = (designs: DesignSummary[]) => designs.map((each) => each.title)

  test('newest first goes by when a design was made, edits aside', () => {
    expect(titles(visibleDesigns({ designs: list, query: '', sort: 'created' }))).toEqual(['Blank', 'New hoodie', 'Old tee'])
  })

  test('status keeps drafts or published designs', () => {
    expect(titles(visibleDesigns({ designs: list, query: '', sort: 'recent', status: 'draft' }))).toEqual(['Old tee', 'Blank'])
    expect(titles(visibleDesigns({ designs: list, query: '', sort: 'recent', status: 'published' }))).toEqual(['New hoodie'])
  })

  test('garment keeps designs on that garment; one the list did not describe only shows under all', () => {
    expect(summaryGarment({ design: list[0]! })).toBe('tee')
    expect(summaryGarment({ design: list[2]! })).toBeNull()
    expect(titles(visibleDesigns({ designs: list, query: '', sort: 'recent', garment: 'tee' }))).toEqual(['Old tee'])
    expect(garmentsInList({ designs: list }).map((each) => each.id)).toContain('tee')
  })

  test('each empty list says what was looked for', () => {
    expect(emptyListMessage({ query: ' zebra ', garmentLabel: null, status: 'all' })).toEqual({
      text: 'No designs match “zebra”.',
      clear: 'Clear the search',
    })
    expect(emptyListMessage({ query: '', garmentLabel: 'Hoodie', status: 'published' }).text).toBe(
      'No published hoodie designs yet. Publish a design from its card when you want votes.',
    )
    expect(emptyListMessage({ query: '', garmentLabel: null, status: 'draft' })).toEqual({
      text: 'No drafts. Everything here is published.',
      clear: 'Show all designs',
    })
    expect(emptyListMessage({ query: 'crest', garmentLabel: 'Hoodie', status: 'all' })).toEqual({
      text: 'No hoodie designs match “crest”.',
      clear: 'Clear the search and filters',
    })
  })

  test('the view is remembered; an older saved sort still counts, junk falls back', () => {
    const stored = new Map<string, string>()
    const storage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) }
    expect(readStudioView({ storage })).toEqual(DEFAULT_STUDIO_VIEW)
    writeStudioSort({ storage, sort: 'name' })
    expect(readStudioView({ storage }).sort).toBe('name')
    writeStudioView({ storage, view: { sort: 'created', garment: 'tee', status: 'draft', layout: 'list' } })
    expect(readStudioView({ storage })).toEqual({ sort: 'created', garment: 'tee', status: 'draft', layout: 'list' })
    stored.set('flp-studio-view', '{"garment":"spacesuit","status":"maybe","layout":7}')
    expect(readStudioView({ storage })).toEqual({ sort: 'created', garment: 'all', status: 'all', layout: 'grid' })
    stored.set('flp-studio-view', 'not json')
    expect(readStudioView({ storage }).garment).toBe('all')
  })
})

describe('card thumbnails', () => {
  test('use the stored front view only when the published version is the latest', () => {
    const publication = { slug: '0123456789abcdef', status: 'published' as const, seq: 4 }
    expect(storedRenderSrc({ publication, headSeq: 4 })).toBe('/api/flp/public/0123456789abcdef/image?seq=4')
    expect(storedRenderSrc({ publication, headSeq: 5 })).toBeNull()
    expect(storedRenderSrc({ publication: { ...publication, status: 'revoked' }, headSeq: 4 })).toBeNull()
    expect(storedRenderSrc({ publication: null, headSeq: 4 })).toBeNull()
  })

  test('a new save or publish makes a new picture', () => {
    const base = design('Crest', '2026-11-03T10:00:00.000Z')
    expect(thumbnailKey({ design: base })).not.toBe(thumbnailKey({ design: { ...base, headSeq: 2 } }))
    expect(thumbnailKey({ design: base })).not.toBe(thumbnailKey({ design: { ...base, visibility: 'published' } }))
    expect(thumbnailKey({ design: base })).toBe(thumbnailKey({ design: { ...base, title: 'Renamed' } }))
  })
})

describe('stillFrontBox', () => {
  test('the tee front sits across the body from the shoulders', () => {
    expect(stillFrontBox({ tee: true, aspect: 6 / 7, width: 240, height: 260 })).toEqual({
      x: 48,
      y: 260 * 0.04,
      width: 144,
      height: 168,
    })
  })

  test('another garment shows its own front panel, whole and centred at its shape', () => {
    for (const aspect of [0.4, 0.86, 2]) {
      const box = stillFrontBox({ tee: false, aspect, width: 240, height: 260 })
      expect(box.width / box.height).toBeCloseTo(aspect)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.x * 2 + box.width).toBeCloseTo(240)
      expect(box.y * 2 + box.height).toBeCloseTo(260)
    }
  })

  test.each([
    [1, 0.855643],
    [2, HOODIE_V2.regions.front!.surface!.panelAspect],
  ])('a hoodie @%i card draws a hood and sleeves around its front, all of it inside the card', (version, aspect) => {
    const extras = stillExtrasOf({ template: { id: 'hoodie', version } })!
    expect(extras.behind.length).toBeGreaterThanOrEqual(3)
    const box = stillFrontBox({ tee: false, aspect, width: 240, height: 260, extent: extras.extent })
    expect(box.width / box.height).toBeCloseTo(aspect)

    for (const [x, y] of [...extras.behind, ...extras.seams].flat()) {
      expect(x).toBeGreaterThanOrEqual(extras.extent.left)
      expect(x).toBeLessThanOrEqual(extras.extent.right)
      expect(y).toBeGreaterThanOrEqual(extras.extent.bottom)
      expect(y).toBeLessThanOrEqual(extras.extent.top)
      const px = box.x + x * box.width
      const py = box.y + (1 - y) * box.height
      expect(px).toBeGreaterThanOrEqual(0)
      expect(px).toBeLessThanOrEqual(240)
      expect(py).toBeGreaterThanOrEqual(0)
      expect(py).toBeLessThanOrEqual(260)
    }
  })

  test('extras belong to a traced front outline, and other garments have none', () => {
    for (const key of Object.keys(STILL_EXTRAS)) {
      expect(FRONT_OUTLINES[key]).toBeDefined()
    }
    expect(stillExtrasOf({ template: { id: 'coat', version: 1 } })).toBeNull()
  })
})


describe('shaped tee stills (shape v1)', () => {
  test('a neutral shape draws the plain outline at full size', () => {
    const { body } = teeOutlinePoints({})
    expect(body[4]).toEqual([0.8, 0.97])
    expect(teeStillScale({})).toBe(1)
  })

  test('a longer sleeve and hem reach further and shrink the still to fit', () => {
    const shape = { leftSleeveLength: 1, rightSleeveLength: 0, bodyLength: 0.4, bodyWidth: 0, necklineDepth: 0 }
    const { body } = teeOutlinePoints({ shape })
    // The wearer's left sleeve is on screen right; its cuff doubles its reach.
    expect(body[1]![0]).toBeCloseTo(1.12, 5)
    expect(body[8]![0]).toBeCloseTo(0.01, 9)
    expect(teeStillScale({ shape })).toBeLessThan(1)
  })
})

describe('isUntitled', () => {
  test('only the names a new design starts with count as untitled', () => {
    expect(isUntitled({ title: 'Untitled tee' })).toBe(true)
    expect(isUntitled({ title: '  untitled HOODIE ' })).toBe(true)
    expect(isUntitled({ title: 'Untitled Love' })).toBe(false)
    expect(isUntitled({ title: 'Untitled No. 5' })).toBe(false)
    expect(isUntitled({ title: 'Midnight tee' })).toBe(false)
  })

  test('the zip jacket answers to its old name too', () => {
    expect(isUntitled({ title: 'Untitled zip jacket' })).toBe(true)
    expect(isUntitled({ title: 'Untitled coat' })).toBe(true)
  })
})
