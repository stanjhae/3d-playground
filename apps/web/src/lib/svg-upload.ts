import { encodePng, imagePixels, loadImage } from './image-canvas'
import { IMAGE_LIMITS } from './image-validate'

/**
 * SVG uploads, made safe by never storing them: the server and the
 * `design-assets` bucket take PNG and JPEG only, so an SVG is drawn to a
 * PNG in the browser and that PNG is what gets uploaded and validated.
 *
 * Two guards. The file is refused outright if it holds scripts, event
 * handlers, foreignObject, entity declarations or any reference outside
 * itself, so nothing it names is ever fetched or run. And it is drawn
 * through an `<img>`, where browsers run no script and load nothing
 * external whatever the file says.
 */

/** Long side of the PNG an SVG becomes: sharp on a whole front panel. */
export const SVG_RASTER_SIDE = 3600

export const SVG_MESSAGES = {
  unsafe: 'This SVG has scripts or links to other files. Save it as a plain SVG, or as a PNG.',
  noSize: 'This SVG has no size. Give it a width and height or a viewBox, or save it as a PNG.',
  unreadable: 'This SVG could not be drawn. Save it as a PNG and upload that.',
} as const

export function isSvgFile({ file }: { file: { type: string; name?: string } }) {
  return file.type === 'image/svg+xml' || /\.svg$/i.test(file.name ?? '')
}

const UNSAFE = [
  /<script\b/i,
  /<foreignObject\b/i,
  /<!ENTITY/i,
  // A doctype is common in exported files; one with its own declarations isn't.
  /<!DOCTYPE[^>]*\[/i,
  /<\?xml-stylesheet/i,
  /\s(?:xlink:)?href\s*=\s*["']\s*(?!#)/i,
  /\son[a-z]+\s*=/i,
  /url\(\s*["']?\s*(?!#)/i,
  /@import/i,
  /javascript:/i,
]

const UNIT_PX: Record<string, number> = { '': 1, px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pt: 96 / 72, pc: 16 }

function length({ value }: { value: string | undefined }) {
  const match = value ? /^\s*(\d+(?:\.\d+)?)\s*(px|in|cm|mm|pt|pc)?\s*$/i.exec(value) : null
  return match ? Number(match[1]) * UNIT_PX[(match[2] ?? '').toLowerCase()]! : null
}

function attribute({ tag, name }: { tag: string; name: string }) {
  return new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1]
}

export type SvgCheck = { ok: true; width: number; height: number } | { ok: false; message: string }

/** Whether an SVG's text is safe to draw, and its shape. */
export function inspectSvg({ text }: { text: string }): SvgCheck {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0]

  if (!tag) {
    return { ok: false, message: SVG_MESSAGES.unreadable }
  }

  if (UNSAFE.some((pattern) => pattern.test(text))) {
    return { ok: false, message: SVG_MESSAGES.unsafe }
  }

  const viewBox = attribute({ tag, name: 'viewBox' })
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  const boxWidth = viewBox?.length === 4 && viewBox[2]! > 0 ? viewBox[2]! : null
  const boxHeight = viewBox?.length === 4 && viewBox[3]! > 0 ? viewBox[3]! : null
  let width = length({ value: attribute({ tag, name: 'width' }) })
  let height = length({ value: attribute({ tag, name: 'height' }) })

  // One side given: the other follows the viewBox's shape.
  if (width && !height && boxWidth && boxHeight) {
    height = (width * boxHeight) / boxWidth
  } else if (height && !width && boxWidth && boxHeight) {
    width = (height * boxWidth) / boxHeight
  }

  width ??= boxWidth
  height ??= boxHeight

  return width && height && width > 0 && height > 0 ? { ok: true, width, height } : { ok: false, message: SVG_MESSAGES.noSize }
}

/** The pixel size an SVG of `width` × `height` is drawn at. */
export function rasterSize({ width, height }: { width: number; height: number }) {
  const scale = SVG_RASTER_SIDE / Math.max(width, height)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * The SVG with its root given the raster size: one with only a viewBox has
 * no size of its own, and browsers would draw it at a default 300 × 150.
 */
export function sizedSvg({
  text,
  own,
  size,
}: {
  text: string
  /** Its own size in CSS pixels, from `inspectSvg`. */
  own: { width: number; height: number }
  size: { width: number; height: number }
}) {
  return text.replace(/<svg\b[^>]*>/i, (tag) => {
    const bare = tag.replace(/\s(?:width|height)\s*=\s*["'][^"']*["']/gi, '')
    // Without a viewBox the drawing would keep its own size, not scale up.
    const box = attribute({ tag, name: 'viewBox' }) ? '' : ` viewBox="0 0 ${own.width} ${own.height}"`
    return bare.replace(/^<svg\b/i, `<svg width="${size.width}" height="${size.height}"${box}`)
  })
}

/** An SVG file as a PNG file ready for the normal upload, or why not. */
export async function rasteriseSvg({ file }: { file: File }): Promise<{ ok: true; file: File } | { ok: false; message: string }> {
  if (file.size > IMAGE_LIMITS.maxBytes) {
    return { ok: false, message: 'Images must be 10 MB or smaller' }
  }

  const text = await file.text()
  const checked = inspectSvg({ text })

  if (!checked.ok) {
    return checked
  }

  const size = rasterSize(checked)
  const url = URL.createObjectURL(new Blob([sizedSvg({ text, own: checked, size })], { type: 'image/svg+xml' }))

  try {
    const pixels = imagePixels({ image: await loadImage({ src: url }), size })
    const encoded = await encodePng({ pixels })
    return { ok: true, file: new File([encoded.blob], file.name.replace(/\.svg$/i, '') + '.png', { type: 'image/png' }) }
  } catch {
    return { ok: false, message: SVG_MESSAGES.unreadable }
  } finally {
    URL.revokeObjectURL(url)
  }
}
