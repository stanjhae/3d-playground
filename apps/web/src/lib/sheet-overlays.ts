import { useEditorStore } from './editor-store'
import { OUTLINE_COLOR } from './outline-view'
import { panelOutline, panelShapeMask } from './panel-shape'
import { ensureSideShapes, sideShapeKey, sideShapeOf } from './side-shapes'

export type SheetShape = {
  /** The side's shape, opaque inside: cloth colour, pattern and prints are clipped to it. */
  mask: HTMLCanvasElement | null
  /** The garment's silhouette line, drawn over the clipped side. */
  outline: HTMLCanvasElement | null
}

/**
 * Each flat side's shape on a sheet, the one the studio's flat view shows
 * (`side-shapes.ts`), loaded first if it isn't known yet, so the colour is
 * clipped to the garment either way. Shared by Download image's
 * sheet, the tech pack and the virtual shoot's flats, apart from either, so
 * the shoot's chunk doesn't pull Download image's component in with it.
 */
export async function sheetOverlays() {
  const { document } = useEditorStore.getState()
  const src = sideShapeKey({ document })
  const entry = (await ensureSideShapes({ document })) ?? undefined

  return ({ panel, width, height }: { panel: string; width: number; height: number }): SheetShape | null => {
    const { triangles, key } = sideShapeOf({ src, entry, failed: !entry, panel })

    // The code-built tee fills its rectangles: nothing to clip.
    if (!triangles || entry?.source === 'house') {
      return null
    }

    return {
      mask: panelShapeMask({ src: key, panel, triangles, width, height }),
      outline: panelOutline({ src: key, panel, triangles, width, height, color: OUTLINE_COLOR, lineWidth: 2 }),
    }
  }
}
