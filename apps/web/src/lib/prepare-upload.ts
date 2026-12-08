import { IMAGE_LIMITS } from './image-validate'
import { MAX_LAYER_SRC_CHARS } from './look-thumbnail'

/**
 * What the Upload tool hands on, whatever was picked (8 Dec, MVP pass).
 * The server takes PNG and JPEG up to 10 MB and 4096 px a side, and a
 * guest's image lives in the draft as a data URL of at most 1.5M
 * characters. A phone photo is often bigger than either, and a WebP, GIF
 * or (in Safari) HEIC is not a type the server keeps; before, each was
 * simply refused ("That artwork is too heavy."). Now anything the browser
 * can open is redrawn smaller, as PNG when it may hold transparency and
 * as JPEG when not, and only what can't be opened is refused, saying why.
 */

export type UploadLimits = {
  maxBytes: number
  maxDimension: number
  /** Types kept as they are when small enough. */
  keeps: readonly string[]
}

export const CLOUD_UPLOAD_LIMITS: UploadLimits = {
  maxBytes: IMAGE_LIMITS.maxBytes,
  maxDimension: IMAGE_LIMITS.maxDimension,
  keeps: ['image/png', 'image/jpeg'],
}

/** A data URL grows by a third over its bytes; this keeps it under the draft's cap. */
export const GUEST_UPLOAD_LIMITS: UploadLimits = {
  maxBytes: Math.floor(((MAX_LAYER_SRC_CHARS - 64) * 3) / 4),
  maxDimension: 2048,
  keeps: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
}

/** What the file picker offers: every type this can open, not just what the server keeps. */
export const UPLOAD_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg'

export const UPLOAD_MESSAGES = {
  heic: "This browser can't open HEIC photos. Export the photo as a JPEG or PNG and upload that.",
  unreadable: "That file couldn't be opened as an image. Upload a PNG, JPEG, WebP or SVG.",
  tooBig: 'That image is too detailed to fit, even made smaller. Try a smaller or simpler image.',
} as const

export type PreparedUpload =
  | { ok: true; file: Blob; width: number; height: number; resized: boolean }
  | { ok: false; message: string }

export function isHeic({ file }: { file: { type: string; name?: string } }) {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name ?? '')
}

/** Types that may carry transparency, so they stay PNG when redrawn. */
function mayHaveAlpha({ type }: { type: string }) {
  return type !== 'image/jpeg'
}

/** The size a `width` × `height` image is drawn at to fit `maxDimension`. */
export function fittedSize({ width, height, maxDimension }: { width: number; height: number; maxDimension: number }) {
  const fit = Math.min(1, maxDimension / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * fit)), height: Math.max(1, Math.round(height * fit)) }
}

type Drawable = { width: number; height: number; source: CanvasImageSource; close?: () => void }

async function decode({ file }: { file: Blob }): Promise<Drawable | null> {
  try {
    // EXIF turns are applied, so a portrait photo stays upright.
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close() }
  } catch {
    return null
  }
}

async function encode({
  image,
  width,
  height,
  type,
  quality,
}: {
  image: Drawable
  width: number
  height: number
  type: 'image/png' | 'image/jpeg'
  quality: number
}): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')

  if (!context) {
    return null
  }

  if (type === 'image/jpeg') {
    // JPEG has no transparency; white is what most photos assume.
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
  }

  context.imageSmoothingQuality = 'high'
  context.drawImage(image.source, 0, 0, width, height)
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/**
 * `file` as something within `limits`: as picked when it already is,
 * otherwise redrawn. An SVG must be drawn to a PNG first (`uploadablePng`).
 */
export async function prepareUpload({
  file,
  name,
  limits,
}: {
  file: Blob
  /** The picked file's name: a HEIC photo is known by it when its type is blank. */
  name?: string
  limits: UploadLimits
}): Promise<PreparedUpload> {
  const image = await decode({ file })

  if (!image) {
    return { ok: false, message: isHeic({ file: { type: file.type, name } }) ? UPLOAD_MESSAGES.heic : UPLOAD_MESSAGES.unreadable }
  }

  try {
    const fits =
      limits.keeps.includes(file.type) &&
      file.size <= limits.maxBytes &&
      Math.max(image.width, image.height) <= limits.maxDimension

    if (fits) {
      return { ok: true, file, width: image.width, height: image.height, resized: false }
    }

    const type = mayHaveAlpha({ type: file.type }) ? 'image/png' : 'image/jpeg'
    let size = fittedSize({ width: image.width, height: image.height, maxDimension: limits.maxDimension })
    let quality = 0.9

    // Smaller until it fits: JPEG gives up quality first, PNG only size.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const blob = await encode({ image, ...size, type, quality })

      if (!blob) {
        return { ok: false, message: UPLOAD_MESSAGES.unreadable }
      }

      if (blob.size <= limits.maxBytes) {
        return { ok: true, file: blob, ...size, resized: true }
      }

      if (type === 'image/jpeg' && quality > 0.7) {
        quality -= 0.1
      } else {
        size = fittedSize({ ...size, maxDimension: Math.max(size.width, size.height) * 0.75 })
      }
    }

    return { ok: false, message: UPLOAD_MESSAGES.tooBig }
  } finally {
    image.close?.()
  }
}

/** A Blob as a data URL, for a guest's draft. */
export function blobDataUrl({ blob }: { blob: Blob }) {
  return new Promise<string | null>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}
