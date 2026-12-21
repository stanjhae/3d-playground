import type { GraphicLayer, PanelId } from './design-document'
import { type PlaceableLayer, layerBox } from './layer-hit'
import { TEXT_SCALE_MIN } from './layer-scale'
import { DEFAULT_PANEL_UV } from './panel-uv'
import { PRINT_SPACES } from './print-space.gen'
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

export const CM_PER_INCH = 2.54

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

/**
 * Where a placed print sits on its side and how big it prints, in
 * centimetres, as you look at the side (the 2D panel's frame): what a
 * factory or print shop is told ("28 cm wide, 7.5 cm below the top,
 * centred"). Measured on the print's own box, before any turn.
 */
export type PrintPlacement = {
  widthCm: number
  heightCm: number
  /** From the top of the side down to the print's top edge. */
  belowTopCm: number
  /** From the side's centre line to the print's centre: positive to the right as you look. */
  fromCentreCm: number
  measured: boolean
}

export function printPlacement({ layer, panelSize }: { layer: PlaceableLayer; panelSize: PanelPrintSize }): PrintPlacement {
  const box = layerBox({ layer })
  return {
    widthCm: box.width * panelSize.widthCm,
    heightCm: box.height * panelSize.heightCm,
    // Panel y runs up from the hem: 1 is the top.
    belowTopCm: (1 - layer.y - box.height / 2) * panelSize.heightCm,
    fromCentreCm: (layer.x - 0.5) * panelSize.widthCm,
    measured: panelSize.measured,
  }
}

/**
 * Centimetres of cloth one atlas width spans on a template's garment, so a
 * base stripe's or check's repeat (`period`, in atlas widths) can be told in
 * cm. A model with a measured print space says it outright; otherwise the
 * front's height on the cloth over its height in the atlas (the scale the
 * garment-phased pattern is drawn at). Null in Pattern mode, where the
 * pieces carry their own print UVs, and where nothing measures it.
 */
export function atlasWidthCm({ template, patternMode = false }: { template: { id: string; version: number } | null; patternMode?: boolean }) {
  const resolved = template && !patternMode ? resolveTemplate(template) : null

  if (!resolved?.ok) {
    return null
  }

  const { manifest } = resolved
  const space = manifest.geometry.kind === 'glb' ? PRINT_SPACES[manifest.geometry.file] : undefined

  if (space) {
    return { cm: space.metresPerUv * 100, measured: true }
  }

  const front = Object.values(manifest.regions).find((region) => region.renderPanel === 'front')

  if (!front) {
    return null
  }

  const size = panelPrintSize({ template, panel: 'front' })
  const atlasHeights = Math.max(0.01, front.uv.v1 - front.uv.v0)
  return { cm: (size.heightCm / atlasHeights) * (manifest.atlas.height / manifest.atlas.width), measured: size.measured }
}

/** A base pattern's repeat (`period`, atlas widths) in cm on the cloth, or null where unknown. */
export function repeatCm({ template, period, patternMode = false }: { template: { id: string; version: number } | null; period: number; patternMode?: boolean }) {
  const scale = atlasWidthCm({ template, patternMode })
  return scale ? { cm: period * scale.cm, measured: scale.measured } : null
}

/**
 * A fill's repeat (`tile`, a share of the front's width) in cm on the cloth,
 * or null where unknown. The front's width is the same length of cloth for
 * every panel (`drawPrintSpaceFill`), so this holds on the sleeves too.
 */
export function fillRepeatCm({ template, tile }: { template: { id: string; version: number } | null; tile: number }) {
  const scale = atlasWidthCm({ template })
  const resolved = template ? resolveTemplate(template) : null
  const front = resolved?.ok ? Object.values(resolved.manifest.regions).find((region) => region.renderPanel === 'front') : undefined
  return scale && front ? { cm: tile * (front.uv.u1 - front.uv.u0) * scale.cm, measured: scale.measured } : null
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

/** Below this printed letter height a word won't read on cloth (client clip 12, 11 Dec). */
export const MIN_LETTER_HEIGHT_CM = 0.5

/** How tall a word's letters print on its side, in cm (its em box, as `layerBox` measures it). */
export function letterHeightCm({ layer, panelSize }: { layer: PlaceableLayer; panelSize: PanelPrintSize }) {
  if (layer.kind !== 'text') {
    return 0
  }

  // As `layerBox`: the atlas share, over the panel's share of the atlas.
  const surface = layer.surface
  const rect = surface ? (surface.uv ?? DEFAULT_PANEL_UV[layer.panel]!) : null
  const share = (layer.scaleY ?? layer.scale) * 0.9 * (surface && rect ? surface.stretchY / Math.max(0.01, rect.v1 - rect.v0) : 1)
  return share * panelSize.heightCm
}

/**
 * The smallest a word may be made on its side by the size controls: the
 * text floor, or where its letters reach 5 mm tall, whichever is larger.
 */
export function smallestLegibleTextScale({ layer, panelSize }: { layer: PlaceableLayer; panelSize: PanelPrintSize }) {
  const perScale = letterHeightCm({ layer: { ...layer, scale: 1, scaleY: undefined } as PlaceableLayer, panelSize })
  return Math.max(TEXT_SCALE_MIN, perScale > 0 ? MIN_LETTER_HEIGHT_CM / perScale : TEXT_SCALE_MIN)
}

/** Below this letter height the size controls say how small a word prints. */
const LEGIBILITY_NOTE_CM = 1

/** Said under the size controls when a word nears the smallest legible print. */
export function legibilityNote({ letterCm, unit }: { letterCm: number; unit: 'cm' | 'in' }) {
  if (letterCm >= LEGIBILITY_NOTE_CM) {
    return null
  }

  const show = (cm: number) => `${(Math.round((unit === 'in' ? cm / CM_PER_INCH : cm) * 10) / 10).toFixed(1)} ${unit}`
  return `Letters print about ${show(letterCm)} tall. Below ${show(MIN_LETTER_HEIGHT_CM)} a print may not be legible.`
}
