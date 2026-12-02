import { describe, expect, test } from 'vitest'

import {
  SHARE_CARD,
  SHARE_CARD_CALL,
  fitWithEllipsis,
  isShareCardFingerprint,
  layoutShareCard,
  shareCardFileName,
  shareCardFingerprint,
  shareCardOfPath,
  wrapText,
} from './share-card'

/** A stand-in for canvas `measureText`: every character is 0.6 em wide. */
const measure = (text: string, font: string) => text.length * Number(font.match(/(\d+)px/)![1]) * 0.6

describe('share card fingerprint', () => {
  test('is 16 hex characters, the same for the same words and different for others', async () => {
    const a = await shareCardFingerprint({ title: 'Hood up', displayName: 'Ada' })

    expect(isShareCardFingerprint(a)).toBe(true)
    expect(await shareCardFingerprint({ title: 'Hood up', displayName: 'Ada' })).toBe(a)
    expect(await shareCardFingerprint({ title: 'Hood up', displayName: null })).not.toBe(a)
    expect(await shareCardFingerprint({ title: 'Hood up!', displayName: 'Ada' })).not.toBe(a)
    // The two fields can't run into each other.
    expect(await shareCardFingerprint({ title: 'Hood', displayName: 'up Ada' })).not.toBe(
      await shareCardFingerprint({ title: 'Hood up', displayName: 'Ada' }),
    )
  })

  test('is carried in the stored file name, and read back from the path', () => {
    const name = shareCardFileName({ fingerprint: '0123456789abcdef', mimeType: 'image/jpeg' })

    expect(name).toBe('og-0123456789abcdef.jpg')
    expect(shareCardOfPath({ path: `owner/design/v3/${name}` })).toEqual({ fingerprint: '0123456789abcdef', mimeType: 'image/jpeg' })
    expect(shareCardOfPath({ path: 'owner/design/v3/og-0123456789abcdef.png' })?.mimeType).toBe('image/png')
    expect(shareCardOfPath({ path: 'owner/design/v3/view_front.jpg' })).toBeNull()
    expect(shareCardOfPath({ path: 'owner/design/v3/og.jpg' })).toBeNull()
    expect(shareCardOfPath({ path: undefined })).toBeNull()
  })
})

describe('share card text', () => {
  test('wraps by words and breaks a word longer than the line', () => {
    expect(wrapText({ text: 'one two three', font: '10px x', maxWidth: 50, measure })).toEqual(['one two', 'three'])
    expect(wrapText({ text: 'abcdefghijkl', font: '10px x', maxWidth: 30, measure })).toEqual(['abcde', 'fghij', 'kl'])
  })

  test('cuts with an ellipsis only when the text would not fit', () => {
    expect(fitWithEllipsis({ text: 'short', font: '10px x', maxWidth: 100, measure })).toBe('short')
    const cut = fitWithEllipsis({ text: 'a much longer line', font: '10px x', maxWidth: 60, measure })

    expect(cut.endsWith('…')).toBe(true)
    expect(measure(cut, '10px x')).toBeLessThanOrEqual(60)
  })
})

describe('layoutShareCard', () => {
  const inside = ({ x, y, width = 0, height = 0 }: { x: number; y: number; width?: number; height?: number }) =>
    x >= 0 && y >= 0 && x + width <= SHARE_CARD.width && y + height <= SHARE_CARD.height

  test('puts the 4:5 front view, title, maker, call to vote and credit inside 1200×630', () => {
    const layout = layoutShareCard({ title: 'Hood up', displayName: 'Ada', credit: 'Hoodie by Style3D CG · CC BY 4.0', measure })

    expect(layout.frame.width / layout.frame.height).toBe(4 / 5)
    expect(inside(layout.frame)).toBe(true)
    expect(inside(layout.call.box)).toBe(true)
    expect(inside(layout.mark)).toBe(true)
    expect(layout.title.map((run) => run.text)).toEqual(['Hood up'])
    expect(layout.byline?.text).toBe('by Ada')
    expect(layout.call.text).toBe(SHARE_CARD_CALL)
    expect(layout.credit?.text).toBe('HOODIE BY STYLE3D CG · CC BY 4.0')
    // The copy never runs under the garment.
    for (const run of [...layout.title, layout.byline!]) {
      expect(run.x + measure(run.text, run.font)).toBeLessThan(layout.frame.x)
    }
    // Nor do the words reach the call to vote.
    expect(layout.byline!.y + 30).toBeLessThan(layout.call.box.y)
  })

  test('a long title shrinks, then stops at three lines with an ellipsis', () => {
    const long = layoutShareCard({ title: 'word '.repeat(60), displayName: null, credit: null, measure })

    expect(long.title).toHaveLength(3)
    expect(long.title.at(-1)!.text.endsWith('…')).toBe(true)
    expect(long.title[0]!.font).toMatch(/^800 46px/)
    expect(long.title.at(-1)!.y + 46).toBeLessThan(long.call.box.y)

    const medium = layoutShareCard({ title: 'A rather long design title here', displayName: null, credit: null, measure })
    expect(medium.title.length).toBeLessThanOrEqual(3)
    expect(medium.title.every((run) => !run.text.endsWith('…'))).toBe(true)
  })

  test('colourways show as a strip of cloth dots over the foot of the picture (published looks)', () => {
    const layout = layoutShareCard({ title: 'Four ways', displayName: 'Ada', credit: null, swatches: ['#111111', '#ff0000', '#00ff00', '#0000ff'], measure })
    const strip = layout.swatches!

    expect(strip.dots.map((dot) => dot.color)).toEqual(['#111111', '#ff0000', '#00ff00', '#0000ff'])
    // Inside the frame, centred, clear of its edges.
    expect(strip.box.x).toBeGreaterThan(layout.frame.x)
    expect(strip.box.x + strip.box.width).toBeLessThan(layout.frame.x + layout.frame.width)
    expect(strip.box.x - layout.frame.x).toBeCloseTo(layout.frame.x + layout.frame.width - (strip.box.x + strip.box.width))
    expect(strip.box.y + strip.box.height).toBeLessThan(layout.frame.y + layout.frame.height)
    for (const dot of strip.dots) {
      expect(dot.x - dot.radius).toBeGreaterThan(strip.box.x)
      expect(dot.x + dot.radius).toBeLessThan(strip.box.x + strip.box.width)
    }
  })

  test('one colour, or none, draws no strip', () => {
    expect(layoutShareCard({ title: 'Solo', displayName: null, credit: null, swatches: ['#111111'], measure }).swatches).toBeNull()
    expect(layoutShareCard({ title: 'Solo', displayName: null, credit: null, measure }).swatches).toBeNull()
  })

  test('without a public name there is no byline, and a project-made garment has no credit', () => {
    const layout = layoutShareCard({ title: 'Vest', displayName: null, credit: null, measure })

    expect(layout.byline).toBeNull()
    expect(layout.credit).toBeNull()
  })

  test('a long credit shrinks to fit rather than being cut', () => {
    const credit = 'T-shirt by ajith98adithya (modified) · CC BY 4.0'
    const layout = layoutShareCard({ title: 'Tee', displayName: null, credit, measure })

    expect(layout.credit?.text).toBe(credit.toUpperCase())
    expect(Number(layout.credit!.font.match(/(\d+)px/)![1])).toBeLessThanOrEqual(13)
  })
})
