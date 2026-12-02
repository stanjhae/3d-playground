import { isSafeGraphicsPath } from './look-thumbnail.ts'

/**
 * Recolouring a library graphic (2 Dec): its SVG text has each fill, stroke
 * and gradient-stop colour swapped before it is decoded, so the atlas, the
 * 2D panels and the 3D garment all draw the swapped colours from one image.
 * Uploaded rasters have no colours to name, so only `/graphics/*.svg` can.
 */

/** A colour as a paint attribute (`fill="#abc"`) or a style property (`fill:#abc`). */
const PAINT_COLOUR =
  /\b(fill|stroke|stop-color|flood-color|lighting-color|color)(\s*=\s*["']\s*|\s*:\s*)(#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3}))(?![0-9a-fA-F])/g

/** `#ABC` or `#aabbcc` as lowercase `#aabbcc`; anything else is null. */
export function normalizeHexColour({ value }: { value: string }) {
  const raw = value.trim().toLowerCase()

  if (/^#[0-9a-f]{6}$/.test(raw)) {
    return raw
  }

  if (/^#[0-9a-f]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`
  }

  return null
}

/**
 * The swaps in one form per look: lowercase keys in order, no colour
 * swapped for itself, nothing unreadable. None left is null, so the layer
 * leaves the field out and keeps its own colours.
 */
export function normalizeRecolor({ recolor }: { recolor: Readonly<Record<string, string>> | null | undefined }) {
  if (!recolor) {
    return null
  }

  const entries = Object.entries(recolor)
    .map(([from, to]) => [normalizeHexColour({ value: from }), normalizeHexColour({ value: to })] as const)
    .filter((entry): entry is readonly [string, string] => entry[0] !== null && entry[1] !== null && entry[0] !== entry[1])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

  return entries.length ? (Object.fromEntries(entries) as Record<`#${string}`, `#${string}`>) : null
}

/** The distinct colours an SVG paints with, most used first: one swatch each. */
export function svgColours({ svg }: { svg: string }) {
  const counts = new Map<string, number>()

  for (const match of svg.matchAll(PAINT_COLOUR)) {
    const colour = normalizeHexColour({ value: match[3]! })

    if (colour) {
      counts.set(colour, (counts.get(colour) ?? 0) + 1)
    }
  }

  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([colour]) => colour)
}

/** The SVG with each colour named in `recolor` drawn in its new one. */
export function recolorSvg({ svg, recolor }: { svg: string; recolor: Readonly<Record<string, string>> }) {
  const swaps = normalizeRecolor({ recolor })

  if (!swaps) {
    return svg
  }

  return svg.replace(PAINT_COLOUR, (whole, name: string, joint: string, colour: string) => {
    const swapped = swaps[normalizeHexColour({ value: colour }) as `#${string}`]
    return swapped ? `${name}${joint}${swapped}` : whole
  })
}

/** Whether a graphic's source is a library SVG, the only kind that recolours. */
export function canRecolor({ src }: { src: string }) {
  return isSafeGraphicsPath({ src }) && /\.svg$/i.test(src)
}

const KEY_MARK = '#recolor='

/**
 * The key a graphic's decoded image is kept under: its source, plus its
 * swaps when it has any, so two copies in different colours each get their
 * own image and the same colours share one.
 */
export function layerImageKey({ src, recolor }: { src: string; recolor?: Readonly<Record<string, string>> }) {
  const swaps = canRecolor({ src }) ? normalizeRecolor({ recolor }) : null

  if (!swaps) {
    return src
  }

  return `${src}${KEY_MARK}${Object.entries(swaps)
    .map(([from, to]) => `${from.slice(1)}-${to.slice(1)}`)
    .join('.')}`
}

/** A key back into its source and swaps (null when it has none). */
export function parseImageKey({ key }: { key: string }) {
  const at = key.indexOf(KEY_MARK)

  if (at < 0) {
    return { src: key, recolor: null }
  }

  const recolor: Record<string, string> = {}

  for (const pair of key.slice(at + KEY_MARK.length).split('.')) {
    const [from, to] = pair.split('-')

    if (from && to) {
      recolor[`#${from}`] = `#${to}`
    }
  }

  return { src: key.slice(0, at), recolor: normalizeRecolor({ recolor }) }
}

/**
 * A layer's decoded image: its own key's, or while new colours are still
 * decoding, the same graphic in the colours it had, so it never blinks out.
 */
export function imageForKey<T>({ images, key }: { images: Readonly<Record<string, T>> | undefined; key: string }) {
  if (!images) {
    return undefined
  }

  const exact = images[key]

  if (exact) {
    return exact
  }

  const { src } = parseImageKey({ key })

  if (images[src]) {
    return images[src]
  }

  for (const [other, image] of Object.entries(images)) {
    if (other.startsWith(`${src}${KEY_MARK}`)) {
      return image
    }
  }

  return undefined
}

/** Each library SVG's text, fetched once and kept: the app ships ~150 small files. */
const svgTexts = new Map<string, Promise<string | null>>()

export function loadSvgText({ src }: { src: string }) {
  const cached = svgTexts.get(src)

  if (cached) {
    return cached
  }

  if (!canRecolor({ src }) || typeof fetch === 'undefined') {
    return Promise.resolve(null)
  }

  const loading = fetch(src)
    .then((response) => (response.ok ? response.text() : null))
    .catch(() => null)
    .then((text) => {
      // A failed fetch is tried again next time rather than kept.
      if (text === null) {
        svgTexts.delete(src)
      }

      return text
    })
  svgTexts.set(src, loading)
  return loading
}

/** Recoloured SVGs as data URLs, newest last; a handful covers every graphic on a design. */
const recolored = new Map<string, string>()
const RECOLORED_LIMIT = 48

/**
 * The image URL a key decodes from: a data URL of the recoloured SVG, or
 * the source itself when the key has no swaps or the text can't be read.
 */
export async function imageUrlForKey({ key }: { key: string }) {
  const { src, recolor } = parseImageKey({ key })

  if (!recolor || !canRecolor({ src })) {
    return src
  }

  const cached = recolored.get(key)

  if (cached) {
    recolored.delete(key)
    recolored.set(key, cached)
    return cached
  }

  const text = await loadSvgText({ src })

  if (text === null) {
    return src
  }

  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(recolorSvg({ svg: text, recolor }))}`
  recolored.set(key, url)

  if (recolored.size > RECOLORED_LIMIT) {
    recolored.delete(recolored.keys().next().value!)
  }

  return url
}
