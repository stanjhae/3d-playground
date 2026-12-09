import type { DesignDocument } from '../design-document.ts'
import type { PlaceableLayer } from '../layer-hit.ts'
import { type PrintPlacement, type PrintQuality, panelPrintSize, printPlacement, printResolution } from '../print-resolution.ts'

/**
 * Every placed image and word, measured on the cloth for the spec sheet's
 * placement table (expert audit P1-3): its size, where it sits on its side
 * and, for an uploaded picture, how many pixels per inch it has there. From
 * the render document, so sides are as you look at them, as in the studio.
 */

export type ArtworkPlacement = {
  layerId: string
  placement: PrintPlacement
  /** Degrees, as the studio's angle field shows them. */
  rotationDeg: number
  /** An uploaded picture's pixels per inch at this size; null for type and library vectors, or when its pixels are unknown. */
  ppi: { dpi: number; quality: PrintQuality } | null
  /** Drawn from vectors (words, library graphics): sharp at any size. */
  vector: boolean
}

export function artworkPlacements({
  document,
  template,
  uploads,
}: {
  document: Pick<DesignDocument, 'layers'>
  template: { id: string; version: number } | null
  /** Uploaded pictures by layer id, with their pixels when known. Graphics not here are library vectors. */
  uploads: ReadonlyMap<string, { width: number; height: number } | null>
}): ArtworkPlacement[] {
  return document.layers.flatMap((layer) => {
    if (layer.kind !== 'graphic' && layer.kind !== 'text') {
      return []
    }

    const panelSize = panelPrintSize({ template, panel: layer.panel, panelAspect: layer.surface?.panelAspect })
    const upload = layer.kind === 'graphic' && uploads.has(layer.id)
    const pixels = upload ? uploads.get(layer.id) : null
    const resolution = layer.kind === 'graphic' && pixels ? printResolution({ layer, pixels, panelSize }) : null
    // Degrees; −0 and −180 read as faults.
    const degrees = Math.round((layer.rotation * 180) / Math.PI)

    return [
      {
        layerId: layer.id,
        placement: printPlacement({ layer: layer as PlaceableLayer, panelSize }),
        rotationDeg: degrees === -180 ? 180 : degrees === 0 ? 0 : degrees,
        ppi: resolution ? { dpi: resolution.dpi, quality: resolution.quality } : null,
        vector: !upload,
      },
    ]
  })
}
