import { useEditorStore } from './editor-store'
import { OUTLINE_COLOR } from './outline-view'
import { type PanelOutlines, loadPanelOutlines, outlinePoints } from './panel-outlines'
import { panelOutline, panelShapeMask, polygonsToTriangles, usePanelShapes } from './panel-shape'

export type SheetShape = {
  /** The side's shape, opaque inside: cloth colour, pattern and prints are clipped to it. */
  mask: HTMLCanvasElement | null
  /** The garment's silhouette line, drawn over the clipped side. */
  outline: HTMLCanvasElement | null
}

const storedTriangles = new Map<string, number[] | null>()

/**
 * A side's outline as kept per template (`public/panel-outlines.json`), as
 * triangles, for the model a document renders on; null when none is kept.
 */
export function storedPanelTriangles({ outlines, modelSrc, panel }: { outlines: PanelOutlines; modelSrc: string; panel: string }): number[] | null {
  const key = `${modelSrc}|${panel}`

  if (!storedTriangles.has(key)) {
    const entry = Object.values(outlines).find((outline) => outline.model === modelSrc)
    const polygons = entry?.panels[panel]
    const triangles = polygons ? polygonsToTriangles(polygons.map(outlinePoints)) : []
    storedTriangles.set(key, triangles.length > 0 ? triangles : null)
  }

  return storedTriangles.get(key) ?? null
}

/**
 * Each flat side's shape on a sheet: the shape traced from the studio's
 * model when it has loaded, else the template's stored outline (fetched
 * when needed), so the colour is clipped to the garment either way. Shared by Download image's
 * sheet, the tech pack and the virtual shoot's flats, apart from either, so
 * the shoot's chunk doesn't pull Download image's component in with it.
 */
export async function sheetOverlays() {
  const shapes = usePanelShapes.getState()
  const modelSrc = useEditorStore.getState().document.modelSrc
  // Only a model the studio hasn't traced yet needs the stored outlines.
  const outlines = modelSrc && shapes.src !== modelSrc ? await loadPanelOutlines() : null

  return ({ panel, width, height }: { panel: string; width: number; height: number }): SheetShape | null => {
    if (!modelSrc) {
      return null
    }

    const live = shapes.src === modelSrc ? shapes.shapes[panel] : undefined
    const triangles = live ?? (outlines ? storedPanelTriangles({ outlines, modelSrc, panel }) : null)

    if (!triangles) {
      return null
    }

    // A stored outline caches apart from the traced one: the two differ a little.
    const src = live ? modelSrc : `${modelSrc}#stored`
    return {
      mask: panelShapeMask({ src, panel, triangles, width, height }),
      outline: panelOutline({ src, panel, triangles, width, height, color: OUTLINE_COLOR, lineWidth: 2 }),
    }
  }
}
