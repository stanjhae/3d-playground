import { useEditorStore } from './editor-store'
import { OUTLINE_COLOR } from './outline-view'
import { outsideVeil, panelOutline, usePanelShapes } from './panel-shape'

/**
 * What goes over each flat side on a sheet: the off-garment shading, then
 * the outline. Shared by Download image's sheet and the virtual shoot's
 * flats, apart from either, so the shoot's chunk doesn't pull Download
 * image's component in with it.
 */
export function sheetOverlays() {
  const shapes = usePanelShapes.getState()
  const modelSrc = useEditorStore.getState().document.modelSrc

  return ({ panel, width, height }: { panel: string; width: number; height: number }) => {
    const triangles = modelSrc && shapes.src === modelSrc ? shapes.shapes[panel] : undefined
    return modelSrc && triangles
      ? [
          outsideVeil({ src: modelSrc, panel, triangles, width, height }),
          panelOutline({ src: modelSrc, panel, triangles, width, height, color: OUTLINE_COLOR, lineWidth: 2 }),
        ]
      : []
  }
}
