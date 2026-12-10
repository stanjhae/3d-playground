import { Resvg, initWasm } from '@resvg/resvg-wasm'
import jpeg from 'jpeg-js'
import * as opentypeModule from 'opentype.js'

import { escapeHtml } from './html-shell.ts'
import {
  SERVER_CARD_FRAME,
  SHARE_CARD,
  SHARE_CARD_COLORS as C,
  type ShareCardLayout,
  layoutShareCard,
} from './share-card.ts'

/**
 * The link-preview card drawn on the server (`api/og-card.ts`), from the
 * published front view, for every listed design: the studio's own card
 * (`share-card-canvas.ts`) exists only for designs published since share
 * cards, and leads with the figure, which publishing could photograph
 * before the figure had loaded (benchmark P1-2). The same layout as the
 * studio's (`layoutShareCard`), with a larger frame and no colourway dots.
 *
 * Pure JavaScript and WebAssembly, so it runs the same in every Vercel
 * region and locally: opentype.js turns the words into outlines (no system
 * fonts needed), resvg draws the SVG and jpeg-js encodes it, which keeps a
 * card near 100 KB where a PNG of the photo was several times that
 * (WhatsApp drops large preview images).
 */

/** The bytes the card needs, read once per instance (`loadCardAssets`). */
export type CardFonts = {
  /** Inter Tight 800, latin then latin-ext: the title and the call to vote. */
  display: opentypeModule.Font[]
  /** Outfit 400, latin then latin-ext: the byline and the credit. */
  body: opentypeModule.Font[]
}

const QUALITY = 86

/**
 * opentype.js as either module system gives it: Vite reads its ES build
 * (named exports), plain Node its UMD build (one default export), and the
 * card function runs in plain Node on Vercel.
 */
const opentype = ('parse' in opentypeModule ? opentypeModule : (opentypeModule as unknown as { default: typeof opentypeModule }).default) as typeof opentypeModule

/** Base64 without Node's Buffer (this module is typed for the browser's globals). */
function base64({ bytes }: { bytes: Uint8Array }) {
  let binary = ''

  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }

  return btoa(binary)
}

function fontsFor({ fonts, css }: { fonts: CardFonts; css: string }) {
  return /^\s*[6-9]00\b/.test(css) ? fonts.display : fonts.body
}

function sizeOf({ css }: { css: string }) {
  return Number(css.match(/(\d+(?:\.\d+)?)px/)?.[1] ?? 16)
}

/**
 * Each character's glyph from the first font that has it, kerned against
 * the one before in the same font. Glyph by glyph rather than through
 * opentype.js's shaper, which throws on some of these fonts' lookups; Latin
 * titles need no shaping. Characters no font has are left out.
 */
function glyphsOf({ text, fonts, size }: { text: string; fonts: opentypeModule.Font[]; size: number }) {
  const placed: Array<{ font: opentypeModule.Font; glyph: opentypeModule.Glyph; x: number }> = []
  let x = 0

  for (const char of text) {
    const font = fonts.find((each) => each.hasChar(char))

    if (!font) {
      continue
    }

    const glyph = font.charToGlyph(char)
    const before = placed.at(-1)
    const scale = size / font.unitsPerEm

    if (before && before.font === font) {
      x += font.getKerningValue(before.glyph, glyph) * scale
    }

    placed.push({ font, glyph, x })
    x += (glyph.advanceWidth ?? 0) * scale
  }

  return { placed, width: x }
}

export function measureText({ fonts, text, css }: { fonts: CardFonts; text: string; css: string }) {
  return glyphsOf({ text, fonts: fontsFor({ fonts, css }), size: sizeOf({ css }) }).width
}

/**
 * One line of text as an SVG path. `y` is the top of the line, as the
 * studio's canvas draws it (`textBaseline = 'top'`); `anchor` middle centres it on `x`.
 */
function textPath({
  fonts,
  text,
  css,
  x,
  y,
  fill,
  anchor = 'start',
}: {
  fonts: CardFonts
  text: string
  css: string
  x: number
  y: number
  fill: string
  anchor?: 'start' | 'middle'
}) {
  const size = sizeOf({ css })
  const family = fontsFor({ fonts, css })
  const { placed, width } = glyphsOf({ text, fonts: family, size })
  const lead = family[0]

  if (!lead || placed.length === 0) {
    return ''
  }

  const baseline = y + size * (lead.ascender / (lead.ascender - lead.descender))
  const left = anchor === 'middle' ? x - width / 2 : x
  const data = placed.map(({ glyph, x: at }) => glyph.getPath(left + at, baseline, size).toPathData(2)).filter(Boolean)

  return `<path fill="${fill}" d="${data.join(' ')}"/>`
}

/** The FLV mark (`public/brand/flv-mark.svg`), drawn from its own outline. */
const MARK_PATH = 'M0 0H36V13H14V25H30V38H14V60H0ZM43 0H57V47H75V60H43ZM70 0H84L91 30L98 0H112L98 60H84Z'

export function cardLayout({
  fonts,
  title,
  displayName,
  credit,
}: {
  fonts: CardFonts
  title: string
  displayName: string | null
  credit: string | null
}): ShareCardLayout {
  return layoutShareCard({
    title,
    displayName,
    credit,
    frameSize: SERVER_CARD_FRAME,
    creditUnderCall: true,
    measure: (text, css) => measureText({ fonts, text, css }),
  })
}

/** The four corners outside a rounded rectangle: painted over a square picture, they round it. */
function cornerWedges({ x, y, width, height, radius: r }: { x: number; y: number; width: number; height: number; radius: number }) {
  const right = x + width
  const bottom = y + height
  return [
    `M${x} ${y}H${x + r}A${r} ${r} 0 0 0 ${x} ${y + r}Z`,
    `M${right} ${y}V${y + r}A${r} ${r} 0 0 0 ${right - r} ${y}Z`,
    `M${right} ${bottom}H${right - r}A${r} ${r} 0 0 0 ${right} ${bottom - r}Z`,
    `M${x} ${bottom}V${bottom - r}A${r} ${r} 0 0 0 ${x + r} ${bottom}Z`,
  ].join('')
}

/** The page behind everything: paper, the orange glow and the red corner, as `share-card-canvas.ts` paints it. */
const BACKGROUND_FILLS = [C.paper, 'url(#glow)', 'url(#corner)']

/**
 * The card as SVG: the picture embedded as a data URL, every word as
 * outlines. Drawn for speed in resvg's WebAssembly build, where a clip
 * path or a blur costs a second or more on this size: the picture is drawn
 * at its own size (the 480×600 still, `STILL_FRAME`) with the background
 * painted back over its corners to round them, and the frame's shadow is a
 * few faint outlines around it rather than a blur.
 */
export function shareCardSvg({
  fonts,
  title,
  displayName,
  credit,
  picture,
}: {
  fonts: CardFonts
  title: string
  displayName: string | null
  /** The garment's CC BY credit, e.g. "T-shirt by ajith98adithya (modified) · CC BY 4.0": a licence term, so it stays on the card. */
  credit: string | null
  picture: { bytes: Uint8Array; type: string }
}) {
  const layout = cardLayout({ fonts, title, displayName, credit })
  const { frame, mark, call } = layout
  const href = `data:${escapeHtml({ value: picture.type })};base64,${base64({ bytes: picture.bytes })}`
  const text = (run: { text: string; font: string; x: number; y: number }, fill: string, anchor?: 'start' | 'middle') =>
    textPath({ fonts, text: run.text, css: run.font, x: run.x, y: run.y, fill, anchor })
  const wedges = cornerWedges(frame)
  // Overlapping outlines around the frame, fainter and lower as they spread: a soft shadow without a blur.
  const halo = Array.from({ length: 10 }, (_, index) => {
    const spread = 2 + index * 2
    const drop = Math.round(spread * 0.4)
    return `<rect x="${frame.x - spread}" y="${frame.y - spread + drop}" width="${frame.width + spread * 2}" height="${frame.height + spread * 2}" rx="${frame.radius + spread}" fill="none" stroke="${C.ink}" stroke-width="4" stroke-opacity="${(0.022 * (1 - index / 10)).toFixed(4)}"/>`
  }).join('\n')

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${SHARE_CARD.width}" height="${SHARE_CARD.height}" viewBox="0 0 ${SHARE_CARD.width} ${SHARE_CARD.height}">
<defs>
<radialGradient id="glow" cx="1020" cy="250" r="560" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#f0650e" stop-opacity="0.2"/><stop offset="1" stop-color="#f0650e" stop-opacity="0"/></radialGradient>
<radialGradient id="corner" cx="0" cy="0" r="420" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#e0141f" stop-opacity="0.08"/><stop offset="1" stop-color="#e0141f" stop-opacity="0"/></radialGradient>
<linearGradient id="accent" x1="${call.box.x}" y1="0" x2="${call.box.x + call.box.width}" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${C.accent}"/><stop offset="1" stop-color="${C.flare}"/></linearGradient>
<linearGradient id="mark" x1="0" y1="0" x2="1" y2="0.27"><stop offset="0" stop-color="${C.accent}"/><stop offset="1" stop-color="${C.flare}"/></linearGradient>
</defs>
${BACKGROUND_FILLS.map((fill) => `<rect width="100%" height="100%" fill="${fill}"/>`).join('\n')}
<image x="${frame.x}" y="${frame.y}" width="${frame.width}" height="${frame.height}" preserveAspectRatio="xMidYMid slice" href="${href}" xlink:href="${href}"/>
${BACKGROUND_FILLS.map((fill) => `<path d="${wedges}" fill="${fill}"/>`).join('\n')}
${halo}
<rect x="${frame.x + 0.5}" y="${frame.y + 0.5}" width="${frame.width - 1}" height="${frame.height - 1}" rx="${frame.radius}" fill="none" stroke="${C.line}"/>
<svg x="${mark.x}" y="${mark.y}" width="${mark.width}" height="${mark.height}" viewBox="0 0 112 60"><path fill="url(#mark)" d="${MARK_PATH}"/></svg>
${layout.title.map((run) => text(run, C.ink)).join('\n')}
${layout.byline ? text(layout.byline, C.muted) : ''}
<rect x="${call.box.x}" y="${call.box.y}" width="${call.box.width}" height="${call.box.height}" rx="${call.box.radius}" fill="url(#accent)"/>
${text(call, C.white)}
${layout.credit ? text(layout.credit, C.muted) : ''}
</svg>`
}

let wasmReady: Promise<void> | null = null

/** Draws the SVG and encodes it as a JPEG. `wasm` is resvg's module bytes, initialised once per instance. */
export async function renderCardJpeg({ svg, wasm }: { svg: string; wasm: () => Promise<Uint8Array> }) {
  wasmReady ??= wasm()
    .then((bytes) => initWasm(bytes))
    .catch((error: unknown) => {
      wasmReady = null
      throw error
    })
  await wasmReady

  const resvg = new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false }, background: C.paper })
  const image = resvg.render()
  const encoded = jpeg.encode({ data: image.pixels, width: image.width, height: image.height }, QUALITY)
  image.free()
  resvg.free()
  return new Uint8Array(encoded.data)
}

/** Parses the font files (WOFF from @fontsource), latin first. */
export function parseCardFonts({ display, body }: { display: ArrayBuffer[]; body: ArrayBuffer[] }): CardFonts {
  return {
    display: display.map((bytes) => opentype.parse(bytes)),
    body: body.map((bytes) => opentype.parse(bytes)),
  }
}
