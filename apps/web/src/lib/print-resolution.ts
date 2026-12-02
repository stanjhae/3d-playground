import type { GraphicLayer, PanelId } from './design-document'
import { layerBox } from './layer-hit'
import { resolveTemplate } from './template-manifest'

/**
 * Print sharpness of an uploaded image (Printful-style check): how many
 * pixels per inch it has at the size it is placed on the panel. A picture
 * looks fine on screen long before it prints well, so the studio warns
 * while the size can still be changed.
 */

/** Below this an image starts to look soft on cloth (DTG print guidance). */
export const SHARP_DPI = 150
/** Below this it will look visibly pixelated. */
export const BLURRY_DPI = 75

const CM_PER_INCH = 2.54

export type PanelPrintSize = {
  widthCm: number
  heightCm: number
  /** True when the template measures the panel; false for an estimate. */
  measured: boolean
}

const NOTE_SIZE = /(\d+(?:\.\d+)?)\s*×\s*(\d+(?:\.\d+)?)\s*cm/

/**
 * Estimated print widths when a template doesn't measure its panels: a
 * body panel of an adult garment, and a sleeve or smaller piece.
 */
const ESTIMATED_WIDTH_CM = { body: 50, other: 30 }

/**
 * The real size of a panel's print area. Templates baked from a measured
 * model note it as "… 54.0 × 63.1 cm." (width × height); others are
 * estimated from the panel's shape so the check still means something.
 */
export function panelPrintSize({
  template,
  panel,
  panelAspect,
}: {
  template: { id: string; version: number } | null
  panel: PanelId
  /** Width / height of the panel on the cloth, when known. */
  panelAspect?: number
}): PanelPrintSize {
  const resolved = template ? resolveTemplate(template) : null
  const region = resolved?.ok
    ? Object.values(resolved.manifest.regions).find((entry) => entry.renderPanel === panel)
    : undefined

  for (const note of region?.notes ?? []) {
    const match = NOTE_SIZE.exec(note)

    if (match) {
      return { widthCm: Number(match[1]), heightCm: Number(match[2]), measured: true }
    }
  }

  const widthCm = panel === 'front' || panel === 'back' ? ESTIMATED_WIDTH_CM.body : ESTIMATED_WIDTH_CM.other
  const aspect = panelAspect ?? region?.surface?.panelAspect ?? 1
  return { widthCm, heightCm: widthCm / Math.max(0.1, aspect), measured: false }
}

export type PrintQuality = 'sharp' | 'soft' | 'blurry'

export type PrintResolution = {
  /** The lower of the two axes' pixels per inch. */
  dpi: number
  quality: PrintQuality
  /** Size on the cloth as placed. */
  printWidthCm: number
  printHeightCm: number
  /** The largest it prints sharp at, keeping its shape. */
  sharpWidthCm: number
  sharpHeightCm: number
  measured: boolean
}

export function printQuality({ dpi }: { dpi: number }): PrintQuality {
  return dpi >= SHARP_DPI ? 'sharp' : dpi >= BLURRY_DPI ? 'soft' : 'blurry'
}

/** Effective resolution of an image layer of `pixels` placed on a panel of `panelSize`. */
export function printResolution({
  layer,
  pixels,
  panelSize,
}: {
  layer: GraphicLayer
  pixels: { width: number; height: number }
  panelSize: PanelPrintSize
}): PrintResolution {
  const box = layerBox({ layer })
  const printWidthCm = Math.max(0.01, box.width * panelSize.widthCm)
  const printHeightCm = Math.max(0.01, box.height * panelSize.heightCm)
  const dpi = Math.min(
    pixels.width / (printWidthCm / CM_PER_INCH),
    pixels.height / (printHeightCm / CM_PER_INCH),
  )
  const shrink = Math.min(1, dpi / SHARP_DPI)

  return {
    dpi: Math.round(dpi),
    quality: printQuality({ dpi }),
    printWidthCm,
    printHeightCm,
    sharpWidthCm: printWidthCm * shrink,
    sharpHeightCm: printHeightCm * shrink,
    measured: panelSize.measured,
  }
}

/** What the inspector says about a placed image, or null when it prints sharp. */
export function printWarning({ resolution }: { resolution: PrintResolution }) {
  if (resolution.quality === 'sharp') {
    return null
  }

  const size = `${resolution.sharpWidthCm.toFixed(0)} × ${resolution.sharpHeightCm.toFixed(0)} cm`

  return {
    title: resolution.quality === 'blurry' ? 'Will print blurry at this size' : 'May print blurry at this size',
    detail: `About ${resolution.dpi} pixels per inch here; ${SHARP_DPI} or more prints sharp. Make it ${size} or smaller, or upload a larger image.`,
  }
}
