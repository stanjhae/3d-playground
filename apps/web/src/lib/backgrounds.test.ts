import './testing/procedural-tee'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { beforeEach, describe, expect, test } from 'vitest'

import { BackgroundChoice } from '../components/editor/BackgroundChoice'
import { backgroundCss, BACKGROUND_IDS, groundCrop, GROUND_ZOOM, DEFAULT_BACKGROUND, isBackgroundId, STAGE_BACKGROUNDS, stageBackground } from './backgrounds'
import { applyCanonicalCommand, createCanonicalStack } from './canonical-commands'
import { createEmptyCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { hashCanonicalDocument } from './canonical-hash'
import { getCanonicalDocument, useEditorStore } from './editor-store'
import { studioEnvAppearance } from './landing-demo'

/** One Background choice for the stage, the share page and the shoot (client clip 14, 11 Dec). */
describe('the backgrounds', () => {
  test('Black, White, Grey, Forest and Beach, in that order', () => {
    expect(STAGE_BACKGROUNDS.map((entry) => entry.label)).toEqual(['Black', 'White', 'Grey', 'Forest', 'Beach'])
    expect(STAGE_BACKGROUNDS.map((entry) => entry.id)).toEqual([...BACKGROUND_IDS])
  })

  test("White is the studio's own sweep, so a design without a background looks as it always did", () => {
    const studio = studioEnvAppearance({ envMode: 'studio' })
    const white = stageBackground({ id: DEFAULT_BACKGROUND })
    expect([white.top, white.bottom]).toEqual([studio.background, studio.backgroundLow])
    expect([white.exposure, white.environmentIntensity, white.keyIntensity]).toEqual([studio.exposure, studio.environmentIntensity, studio.keyIntensity])
    expect(stageBackground({ id: null }).id).toBe('white')
    expect(stageBackground({ id: 'moon' }).id).toBe('white')
  })

  test('Forest and Beach are in-house pictures with daylight; the rest are gradients', () => {
    expect(STAGE_BACKGROUNDS.filter((entry) => entry.image).map((entry) => [entry.id, entry.image, entry.light])).toEqual([
      ['forest', '/backgrounds/forest.webp', 'outdoor'],
      ['beach', '/backgrounds/beach.webp', 'outdoor'],
    ])
    expect(backgroundCss({ id: 'grey' })).toBe('linear-gradient(180deg, #c9cacb, #9fa1a3)')
    // The picture over its own colours, so the box never flashes white while it loads.
    expect(backgroundCss({ id: 'beach' })).toBe('url(/backgrounds/beach.webp) center / cover no-repeat, linear-gradient(180deg, #4a8fcf, #e6c36c)')
  })

  test('Beach is blue at the top and yellow at the bottom', () => {
    const beach = stageBackground({ id: 'beach' })
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(beach.top.slice(at, at + 2), 16))
    const [lr, lg, lb] = [1, 3, 5].map((at) => parseInt(beach.bottom.slice(at, at + 2), 16))
    expect(b!).toBeGreaterThan(r!)
    expect(lr! + lg!).toBeGreaterThan(lb! * 2)
    expect(g).toBeDefined()
  })

  test('only known ids count', () => {
    expect(isBackgroundId('forest')).toBe(true)
    expect(isBackgroundId('studio')).toBe(false)
    expect(isBackgroundId(3)).toBe(false)
  })
})

describe('the design keeps its background', () => {
  test('a document with one reads; White is left out, so an old design hashes as before', async () => {
    const plain = createEmptyCanonicalDocument()
    expect(validateCanonicalDocument({ value: { ...plain, background: { id: 'beach' } } }).ok).toBe(true)
    // A background a later release adds still reads (it shows White here).
    expect(validateCanonicalDocument({ value: { ...plain, background: { id: 'night-sky' } } }).ok).toBe(true)

    const stack = createCanonicalStack({ document: plain })
    const set = applyCanonicalCommand({ stack, command: { type: 'setBackground', background: { id: 'forest' } } })
    expect(set.ok && set.stack.document.background).toEqual({ id: 'forest' })
    const cleared = set.ok ? applyCanonicalCommand({ stack: set.stack, command: { type: 'setBackground', background: null } }) : null
    expect(cleared?.ok && 'background' in cleared.stack.document).toBe(false)
    expect(cleared?.ok ? await hashCanonicalDocument({ document: cleared.stack.document }) : '').toBe(await hashCanonicalDocument({ document: plain }))
  })

  test('the strict reader refuses a malformed background, with its path', () => {
    const plain = createEmptyCanonicalDocument()
    const issues = (value: unknown) => {
      const result = validateCanonicalDocument({ value: { ...plain, background: value } })
      return result.ok ? [] : result.issues.map((issue) => issue.path)
    }

    expect(issues('beach')).toEqual(['$.background'])
    expect(issues({ id: 'Beach Day' })).toEqual(['$.background.id'])
    expect(issues({ id: 'beach', url: 'x' })).toEqual(['$.background.url'])
  })
})

describe('BackgroundChoice', () => {
  test('five radios with a picture and a name each, White chosen at first', () => {
    const html = renderToStaticMarkup(createElement(BackgroundChoice))
    expect(html).toMatch(/aria-label="Background" role="radiogroup"/)
    expect(html.match(/role="radio"/g)).toHaveLength(5)
    expect(html).toContain('data-testid="background-white"')
    expect(html).toMatch(/aria-checked="true"[^>]*data-testid="background-white"/)
    expect(html).toContain('min-h-11')
    expect(html).toContain('>Beach<')
  })
})

describe('the studio saves the background with the design', () => {
  beforeEach(() => {
    useEditorStore.getState().reset()
  })

  test('a choice is an edit saved in the document; undo, reopening and another design follow it', () => {
    const store = () => useEditorStore.getState()
    store().setGarmentId({ garmentId: 'tee' })
    const revision = store().revision

    store().setBackground({ background: 'beach' })
    expect(getCanonicalDocument().background).toEqual({ id: 'beach' })
    expect(store().background).toBe('beach')
    expect(store().revision).toBeGreaterThan(revision)

    // Back to White leaves the key out.
    store().setBackground({ background: 'white' })
    expect('background' in getCanonicalDocument()).toBe(false)
    store().undoLast()
    expect(store().background).toBe('beach')

    store().loadCanonical({ document: { ...createEmptyCanonicalDocument(), background: { id: 'forest' } }, cloud: { designId: 'd1', headSeq: 1, title: 'Reopened' } })
    expect(store().background).toBe('forest')
    // Another design without one opens on White, not on the last one's.
    store().loadCanonical({ document: createEmptyCanonicalDocument(), cloud: { designId: 'd2', headSeq: 1, title: 'Another' } })
    expect(store().background).toBe('white')
  })

  test('one this build does not know opens as White, and stays in the document', () => {
    useEditorStore.getState().loadCanonical({ document: { ...createEmptyCanonicalDocument(), background: { id: 'night-sky' } }, cloud: { designId: 'd1', headSeq: 1, title: 'Later' } })
    expect(useEditorStore.getState().background).toBe('white')
    expect(getCanonicalDocument().background).toEqual({ id: 'night-sky' })
  })
})

/** The garment stands on the sand, not at the waterline (client review, 21 Dec). */
describe('grounded pictures', () => {
  test('Beach and Forest have ground, low in the picture; the gradients have none', () => {
    expect(STAGE_BACKGROUNDS.filter((entry) => entry.ground !== undefined).map((entry) => entry.id)).toEqual(['forest', 'beach'])
    // Past the surf, which ends about 63% down the beach picture.
    expect(stageBackground({ id: 'beach' }).ground).toBeGreaterThan(0.7)
    expect(stageBackground({ id: 'forest' }).ground).toBeGreaterThan(0.8)
  })

  test("the picture's ground row lands on the floor's place on screen", () => {
    for (const floorAt of [0.75, 0.82, 0.9]) {
      const crop = groundCrop({ ground: 0.8, floorAt })
      // The screen row floorAt, read through the crop, is the picture's row 0.8.
      const v = crop.offsetY + crop.repeat * (1 - floorAt)
      expect(1 - v).toBeCloseTo(0.8, 5)
    }
  })

  test('never slides past the picture\'s edges, and keeps it centred side to side', () => {
    const high = groundCrop({ ground: 0.9, floorAt: 0.2 })
    expect(high.offsetY).toBe(0)
    const low = groundCrop({ ground: 0.1, floorAt: 1 })
    expect(low.offsetY).toBeCloseTo(1 - GROUND_ZOOM)
    expect(groundCrop({ ground: 0.8, floorAt: Number.NaN }).offsetY).toBeGreaterThanOrEqual(0)
    expect(high.offsetX).toBeCloseTo((1 - GROUND_ZOOM) / 2)
  })
})
