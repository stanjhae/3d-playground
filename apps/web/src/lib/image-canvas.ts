import { IMAGE_LIMITS } from './image-validate'
import type { Pixels } from './remove-background'

/**
 * Browser-only pixel helpers for edits made to an upload before it is
 * stored again (background removal, SVG rasterising). Loaded only with
 * those tools, so the studio's first load doesn't carry them.
 */

export async function loadImage({ src }: { src: string }) {
  const image = new Image()
  image.decoding = 'async'
  image.src = src
  await image.decode()
  return image
}

function canvasOf({ width, height }: { width: number; height: number }) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('Canvas is unavailable')
  }

  return { canvas, context }
}

/**
 * The pixels of `image`, scaled down so its longer side is at most
 * `maxSide`, or drawn at exactly `size` (an SVG has no pixels of its own).
 */
export function imagePixels({
  image,
  maxSide = IMAGE_LIMITS.maxDimension,
  size,
}: {
  image: HTMLImageElement
  maxSide?: number
  size?: { width: number; height: number }
}): Pixels {
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth || 1, image.naturalHeight || 1))
  const width = size?.width ?? Math.max(1, Math.round(image.naturalWidth * scale))
  const height = size?.height ?? Math.max(1, Math.round(image.naturalHeight * scale))
  const { context } = canvasOf({ width, height })
  context.drawImage(image, 0, 0, width, height)
  const { data } = context.getImageData(0, 0, width, height)
  return { data, width, height }
}

function toBlob({ canvas }: { canvas: HTMLCanvasElement }) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the image'))), 'image/png')
  })
}

/**
 * A PNG of `pixels` within the upload limit. A transparent photo can run
 * past 10 MB at full size, so it is scaled down until it fits; `scaled`
 * says so, so the person can be told.
 */
export async function encodePng({
  pixels,
  maxBytes = IMAGE_LIMITS.maxBytes,
}: {
  pixels: Pixels
  maxBytes?: number
}): Promise<{ blob: Blob; width: number; height: number; scaled: boolean }> {
  const source = canvasOf({ width: pixels.width, height: pixels.height })
  source.context.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0)
  let blob = await toBlob({ canvas: source.canvas })
  let width = pixels.width
  let height = pixels.height

  for (let attempt = 0; blob.size > maxBytes && attempt < 4; attempt++) {
    const shrink = Math.sqrt(maxBytes / blob.size) * 0.9
    width = Math.max(1, Math.floor(width * shrink))
    height = Math.max(1, Math.floor(height * shrink))
    const smaller = canvasOf({ width, height })
    smaller.context.drawImage(source.canvas, 0, 0, width, height)
    blob = await toBlob({ canvas: smaller.canvas })
  }

  if (blob.size > maxBytes) {
    throw new Error('Images must be 10 MB or smaller')
  }

  return { blob, width, height, scaled: width !== pixels.width }
}
