import { useEditorStore } from '../../lib/editor-store'
import { getGarment } from '../../lib/garments'

/** The studio page's heading, for screen readers: the bar has no room for a visible one (beta audit P2-8). */
export function studioHeading({ garmentId }: { garmentId: string | null | undefined }) {
  return `Design studio: ${getGarment({ garmentId }).label}`
}

export function StudioHeading() {
  const garmentId = useEditorStore((state) => state.garmentId)

  return <h1 className="sr-only">{studioHeading({ garmentId })}</h1>
}
