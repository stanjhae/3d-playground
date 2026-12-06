import { SHARE_CARD } from './share-card.ts'

/**
 * The link-preview card of a matchup: 1200×630, the size every network's
 * large card expects, like a design's own share card (`share-card.ts`).
 * "This or that?" and the call to pick on the left; the two front views in
 * raised 4:5 frames on the right, with an "or" between them. No titles on
 * the card: a design's title can change without a new version, and the
 * card is kept only while both versions in it are live
 * (`currentMatchupCard`).
 *
 * The creator's browser draws it when the matchup is made
 * (`matchup-card-canvas.ts`). Pure layout here, so it is tested directly.
 */

export const MATCHUP_CARD_WORDS = {
  heading: ['This', 'or that?'],
  lines: ['Two designs.', 'One pick.'],
  call: 'Tap to pick',
} as const

const DISPLAY = '"Inter Tight", "Helvetica Neue", Arial, sans-serif'
const BODY = 'Outfit, "Avenir Next", "Segoe UI", sans-serif'

/** Heading sizes, largest first: the largest whose lines fit beside the frames. */
const HEADING_SIZES = [84, 76, 68, 60]

/** The fonts the card draws with, for `document.fonts.load` before drawing. */
export const MATCHUP_CARD_FONTS = [`800 84px ${DISPLAY}`, `400 30px ${BODY}`, `600 26px ${BODY}`] as const

const PAD = 64
/** Each front view is 4:5, so it fills its frame exactly. */
const FRAME = { width: 336, height: 420, radius: 28 }
const GAP = 48
const BADGE_RADIUS = 38
const MARK = { height: 40, ratio: 112 / 60 }

type Box = { x: number; y: number; width: number; height: number; radius: number }

export type MatchupCardLayout = {
  /** The width the copy may take, left of the frames. */
  copyWidth: number
  frames: [Box, Box]
  badge: { x: number; y: number; radius: number; text: string; font: string }
  mark: { x: number; y: number; width: number; height: number }
  heading: Array<{ text: string; font: string; x: number; y: number }>
  lines: Array<{ text: string; font: string; x: number; y: number }>
  call: { text: string; font: string; x: number; y: number; box: Box }
}

export function layoutMatchupCard({ measure }: { measure: (text: string, font: string) => number }): MatchupCardLayout {
  const framesWidth = FRAME.width * 2 + GAP
  const right = SHARE_CARD.width - PAD
  const first = { x: right - framesWidth, y: (SHARE_CARD.height - FRAME.height) / 2, ...FRAME }
  const second = { ...first, x: first.x + FRAME.width + GAP }
  const copyX = PAD
  // The copy column ends a gap short of the first frame.
  const copyWidth = first.x - copyX - 32
  const headingSize =
    HEADING_SIZES.find((size) => MATCHUP_CARD_WORDS.heading.every((text) => measure(text, `800 ${size}px ${DISPLAY}`) <= copyWidth)) ??
    HEADING_SIZES[HEADING_SIZES.length - 1]!
  const headingFont = `800 ${headingSize}px ${DISPLAY}`
  const lineFont = MATCHUP_CARD_FONTS[1]
  const callFont = MATCHUP_CARD_FONTS[2]
  const callWidth = Math.ceil(measure(MATCHUP_CARD_WORDS.call, callFont)) + 2 * 30

  return {
    copyWidth,
    frames: [first, second],
    badge: {
      x: first.x + FRAME.width + GAP / 2,
      y: first.y + FRAME.height / 2,
      radius: BADGE_RADIUS,
      text: 'or',
      font: `800 30px ${DISPLAY}`,
    },
    mark: { x: copyX, y: PAD, width: Math.round(MARK.height * MARK.ratio), height: MARK.height },
    heading: MATCHUP_CARD_WORDS.heading.map((text, index) => ({ text, font: headingFont, x: copyX, y: 168 + index * Math.round(headingSize * 1.08) })),
    lines: MATCHUP_CARD_WORDS.lines.map((text, index) => ({ text, font: lineFont, x: copyX, y: 360 + index * 40 })),
    call: {
      text: MATCHUP_CARD_WORDS.call,
      font: callFont,
      x: copyX + 30,
      y: 476,
      box: { x: copyX, y: 458, width: callWidth, height: 60, radius: 30 },
    },
  }
}

/** Where an image of any shape is drawn to cover its frame, centred. */
export function coverRect({ frame, width, height }: { frame: { x: number; y: number; width: number; height: number }; width: number; height: number }) {
  const scale = Math.max(frame.width / width, frame.height / height)
  const drawWidth = width * scale
  const drawHeight = height * scale
  return { x: frame.x + (frame.width - drawWidth) / 2, y: frame.y + (frame.height - drawHeight) / 2, width: drawWidth, height: drawHeight }
}
