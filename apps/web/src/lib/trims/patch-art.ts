import { CanvasTexture, SRGBColorSpace } from 'three'

import type { GarmentPocket } from './garment-trims.ts'

/**
 * A patch's words or graphic as a texture across its box (`buildPocket`'s
 * `art` UVs), in its ink: words set in a heavy sans, fitted to the patch
 * inside a margin; a library graphic (`/graphics/<id>.svg`) filled with the
 * ink. Drawn on a canvas of its own, apart from the studio's text layers.
 * A graphic arrives a moment later: `onReady` is called when it has.
 */

/** The share of the patch's width and height left round the art. */
export const PATCH_ART_MARGIN = 0.2
const LONG_SIDE_PX = 512

export function patchArtKey(pocket: Pick<GarmentPocket, 'text' | 'graphic' | 'ink' | 'w' | 'h' | 'shape'>) {
  return `${pocket.text ?? ''}|${pocket.graphic ?? ''}|${pocket.ink ?? ''}|${pocket.w}x${pocket.h}|${pocket.shape ?? 'rect'}`
}

export function patchArtTexture({ pocket, onReady }: { pocket: Pick<GarmentPocket, 'text' | 'graphic' | 'ink' | 'w' | 'h' | 'shape'>; onReady: () => void }): CanvasTexture | null {
  if (typeof document === 'undefined' || (!pocket.text && !pocket.graphic)) {
    return null
  }

  const aspect = pocket.w / pocket.h
  const canvas = document.createElement('canvas')
  canvas.width = aspect >= 1 ? LONG_SIDE_PX : Math.round(LONG_SIDE_PX * aspect)
  canvas.height = aspect >= 1 ? Math.round(LONG_SIDE_PX / aspect) : LONG_SIDE_PX
  const context = canvas.getContext('2d')
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4

  if (!context) {
    return texture
  }

  const ink = pocket.ink ?? '#efe8d8'
  // A shield narrows to its point: its art sits a little higher, in the wide part.
  const shield = pocket.shape === 'shield'
  const box = {
    x: canvas.width * PATCH_ART_MARGIN,
    y: canvas.height * (shield ? PATCH_ART_MARGIN * 0.8 : PATCH_ART_MARGIN),
    w: canvas.width * (1 - PATCH_ART_MARGIN * 2),
    h: canvas.height * (1 - PATCH_ART_MARGIN * 2) * (shield ? 0.8 : 1),
  }

  if (pocket.text) {
    const lines = pocket.text.trim().split(/\s+/).length > 1 && aspect < 1.6 ? splitInTwo(pocket.text.trim()) : [pocket.text.trim()]
    let size = box.h / lines.length

    context.font = `800 ${size}px system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif`
    const widest = Math.max(...lines.map((line) => context.measureText(line).width))
    size = Math.min(size * 0.9, (size * box.w) / Math.max(1, widest))
    context.font = `800 ${size}px system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif`
    context.fillStyle = ink
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    lines.forEach((line, k) => context.fillText(line, box.x + box.w / 2, box.y + box.h / 2 + (k - (lines.length - 1) / 2) * size * 1.05))
    texture.needsUpdate = true
    return texture
  }

  const image = new Image()
  image.decoding = 'async'
  image.onload = () => {
    const fit = Math.min(box.w / (image.naturalWidth || 1), box.h / (image.naturalHeight || 1))
    const w = (image.naturalWidth || 1) * fit
    const h = (image.naturalHeight || 1) * fit
    context.drawImage(image, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h)
    // The graphic's shape, filled with the ink.
    context.globalCompositeOperation = 'source-in'
    context.fillStyle = ink
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.globalCompositeOperation = 'source-over'
    texture.needsUpdate = true
    onReady()
  }
  image.src = `/graphics/${pocket.graphic}.svg`
  return texture
}

/** Words in two lines as even as a space between them makes them. */
export function splitInTwo(text: string): string[] {
  const words = text.split(/\s+/)
  let best = [text]
  let gap = Infinity

  for (let k = 1; k < words.length; k += 1) {
    const a = words.slice(0, k).join(' ')
    const b = words.slice(k).join(' ')

    if (Math.abs(a.length - b.length) < gap) {
      gap = Math.abs(a.length - b.length)
      best = [a, b]
    }
  }

  return best
}
