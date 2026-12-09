import type { Capture, CaptureRequest } from './capture.ts'
import type { Rgba } from './rectify.ts'

/**
 * The browser's side of paper capture: a photo file decoded to pixels (at
 * most `MAX_SIDE` across, which keeps the markers sharp and the worker
 * quick), the trace worker run once per request, and a traced picture
 * turned into an image URL for the drawing surface.
 */

const MAX_SIDE = 2000

export async function decodePhoto(file: Blob): Promise<Rgba> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const { data } = context.getImageData(0, 0, width, height)
  return { width, height, data }
}

/** One capture in its own worker, ended when it answers (or fails). */
export function capture(request: CaptureRequest): Promise<Capture> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../workers/trace.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<Capture>) => {
      worker.terminate()
      resolve(event.data)
    }
    worker.onerror = (event) => {
      worker.terminate()
      reject(new Error(event.message || 'The trace worker stopped'))
    }
    // A copy goes: the photo stays here for the corners, if they're needed.
    worker.postMessage(request)
  })
}

/** A flat picture as an object URL (PNG), for an SVG `<image>`. The caller revokes it. */
export async function pictureUrl(picture: Rgba): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = picture.width
  canvas.height = picture.height
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(picture.data), picture.width, picture.height), 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))

  if (!blob) {
    throw new Error('The traced picture couldn’t be drawn')
  }

  return URL.createObjectURL(blob)
}

/** The sketch sheet as a PDF download. */
export async function downloadSheet(paper: 'a4' | 'letter') {
  const { sketchSheetPdf } = await import('./sheet-pdf.ts')
  const bytes = sketchSheetPdf({ paper })
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `sketch-sheet-${paper === 'a4' ? 'a4' : 'letter'}.pdf`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
