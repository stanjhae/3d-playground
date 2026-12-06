import { type PlaceableLayer, layerVoice } from './layer-hit'

/**
 * Where a mark or word sits after it moved, grew or turned, in words for
 * the studio's live region (workstream K, 6 Dec). The on-screen drag
 * readout is hidden from screen readers (it changes every frame); this is
 * said once, when a drag ends or an arrow key lands, in the same units as
 * the Tech inspector's fields: percent of the panel, and degrees.
 */

type Pose = Pick<PlaceableLayer, 'x' | 'y' | 'scale' | 'rotation'> & { scaleY?: number }

const percent = (value: number) => `${Math.round(value * 100)}%`

function heightOf({ layer }: { layer: PlaceableLayer | Pose }) {
  return 'kind' in layer && layer.kind === 'pattern' ? layer.scale : (layer.scaleY ?? layer.scale)
}

function degreesOf({ rotation }: { rotation: number }) {
  const degrees = Math.round((rotation * 180) / Math.PI)
  return Object.is(degrees, -0) ? 0 : degrees
}

/**
 * What changed between `before` and `layer`, as one sentence, or null if
 * nothing a person would notice did (a press with no drag).
 */
export function placementVoice({ layer, before }: { layer: PlaceableLayer; before: Pose }): string | null {
  const name = layerVoice({ layer })
  const parts: string[] = []

  if (percent(layer.x) !== percent(before.x) || percent(layer.y) !== percent(before.y)) {
    parts.push(`position X ${percent(layer.x)}, Y ${percent(layer.y)}`)
  }

  if (percent(layer.scale) !== percent(before.scale) || percent(heightOf({ layer })) !== percent(heightOf({ layer: before }))) {
    parts.push(`width ${percent(layer.scale)}, height ${percent(heightOf({ layer }))}`)
  }

  if (degreesOf(layer) !== degreesOf(before)) {
    parts.push(`turned to ${degreesOf(layer)}°`)
  }

  return parts.length === 0 ? null : `${name}: ${parts.join('; ')}.`
}
