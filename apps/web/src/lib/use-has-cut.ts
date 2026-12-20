import { useEditorStore, usePatternAvailable, useShapeSpec } from './editor-store'
import { garmentStructural } from './garments'

/** Whether the Garment step has something to say about the open garment's cut (`StructureRail`). */
export function useHasCut() {
  const garmentId = useEditorStore((state) => state.garmentId)
  const inPattern = useEditorStore((state) => Boolean(state.document.pattern))
  const spec = useShapeSpec()
  const patternable = usePatternAvailable()
  return inPattern || spec !== null || !patternable || garmentStructural({ garmentId }).length > 0
}
